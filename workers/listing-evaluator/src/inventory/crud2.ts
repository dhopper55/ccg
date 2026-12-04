import type { Env } from '../env.js';
import { resolveStorageLocationId } from './storage-locations.js';
import { normalizeText, normalizeUrl } from '../utils/text.js';
import { jsonResponse, parseBoundedInt, normalizeInventoryDate, toBooleanInput, currentDateYmd } from '../utils/misc.js';
import { sanitizePatternLookupHtml } from '../utils/html.js';
import { normalizeInventoryImageEntries, INVENTORY_MAX_IMAGES } from '../utils/image.js';
import { dbCreateInventoryItems, dbUpdateInventoryById, dbReplaceInventoryImagesByItemIds, dbSetInventorySoldAvailability, dbDeactivateInventoryItemById, dbSetInventoryReverbListingId, dbSetInventoryFbListingId, dbSetInventoryFbSyncState, dbMarkInventorySoldFromFbm, dbApplyReverbShippingLabelCost, generateUniqueCcgNumber, dbReplaceInventoryTagsByItemIds, normalizeInventoryTagsInput } from './db-write.js';
import { ensureInventoryHostedImageUrls } from './db-images.js';
import { dbUpsertInventoryAddtl, dbSetInventoryFbGroups } from './addtl.js';
import { clFieldsFromBody, dbSetInventoryClListing } from './craigslist.js';
import { offerUpFieldsFromBody, dbSetInventoryOfferUpListing } from './offerup.js';
import { dbGetGxLinkForItem } from '../gx/db.js';
import { syncGxListingOnSave } from '../gx/handlers.js';
import { syncEbayListingOnSave, dbGetEbayLink, endEbayListingForItem } from '../ebay/listing.js';
import { queueFbmUpdateAfterSave } from '../agent/fbm.js';
import { endGxListingForItem } from '../gx/sales.js';
import { resolveReverbCategoryForItem, dbSetCcgCategoryReverbDefault } from './reverb-categories.js';
import { channelCategoryFor } from './channel-category.js';
import { dbGetInventoryItem, dbFindInventoryBySourceListingId, dbFindInventoryBySaleUrl, dbInventoryItemHasPackageChildren } from './db-core.js';
import { dbInventoryCategoryExists } from './categories.js';
import { dbPurchaseLotExists } from './purchased-lots.js';
import { normalizeInventoryQueue } from './db-core.js';
import { dbFindTopLevelPackageCategoryId } from './categories.js';
import { buildAdminInventoryItemUrl, toAbsoluteSiteUrl, insertActivityLogBestEffort } from '../admin/activity.js';
import { validateForSaleInventoryFields, resolveToggleTimestamp } from './handlers.js';

import { parseCurrencyAmount } from '../utils/money.js';
import { parseOptionalPositiveInt, normalizeRequiredInventoryBarcode } from '../utils/misc.js';
import {
  parseReverbWizardInput,
  buildReverbListingPayload,
  buildReverbListingUpdatePayload,
  buildReverbShippingPayload,
  fetchReverbShippingMode,
  fetchReverbListingShipping,
  toReverbDescriptionWithNotes,
  parseFinalSaleScope,
  dbGetReverbListingOptions,
  dbSaveReverbListingOptions,
  createReverbListing,
  updateReverbListing,
  endReverbListing,
  toReverbFetchableImageUrl,
  fetchReverbShippingProfiles,
  fetchReverbOrderRaw,
  extractShippingLabelFee,
} from './reverb-listing.js';
import { reverbRequestHeaders } from '../pricing/reverb.js';
import {
  dbSyncManualOrderAfterInventorySave,
  dbFindOrderIdForInventoryItem,
  dbRecordReverbLabelOnOrder,
  dbRecalculateManualOrderTotals,
  logOrderError,
  describeError,
} from '../orders/manual.js';
import { REVERB_SEARCH_API_URL } from '../constants.js';

// True when a CCG Eval evaluation was saved to (or undone on) this item after `since` (ms).
async function claudeSavedSince(env: Env, recordId: string, since: unknown): Promise<boolean> {
  const sinceMs = typeof since === 'number' && Number.isFinite(since) && since > 0 ? since : 0;
  if (!sinceMs) return false;
  try {
    const row = await env.DB.prepare(
      `SELECT 1 AS hit FROM evaluations
       WHERE kind = 'inventory' AND record_id = ? AND source = 'claude-connector'
         AND (created_at > ? OR undone_at > ?)
       LIMIT 1`
    ).bind(recordId, sinceMs, sinceMs).first<{ hit: number }>();
    return Boolean(row);
  } catch {
    // Connector tables not created yet: nothing to guard.
    return false;
  }
}

export async function handleInventoryUpdate(request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const updateIndex = parts.indexOf('update');
  const recordId = updateIndex > 0 ? parts[updateIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }

  // CCG Eval stale-save guard: the page sends when it loaded the item. If Claude saved (or an
  // evaluation was undone) after that, this form is older than the item: refuse, so a stale form
  // never overwrites Claude's save. The page reloads the item when it sees a Claude save, so
  // this only fires when that reload was missed.
  if (await claudeSavedSince(env, recordId, body.claudeGuardSince)) {
    return jsonResponse({
      message: 'Claude updated this item after you opened it. Reload the page to see the changes, then make your edits again.',
      code: 'claude_updated',
    }, 409);
  }

  const sourceListingId = parseOptionalPositiveInt(body.sourceListingId);
  const imageUrl = normalizeText(body.imageUrl, '');
  const imageEntriesInput = normalizeInventoryImageEntries(imageUrl, body.images, body.imageUrls);
  const tags = normalizeInventoryTagsInput(body.tags);
  const title = normalizeText(body.title, '').slice(0, 240);
  const quantity = parseBoundedInt(body.quantity ?? body.qty, 1, 0, 1_000_000);
  const categoryId = parseOptionalPositiveInt(body.categoryId);
  const secondaryCategoryId = parseOptionalPositiveInt(body.secondaryCategoryId);
  const purchaseLotId = parseOptionalPositiveInt(body.purchaseLotId);
  const brand = normalizeText(body.brand, '').slice(0, 120);
  const queueInput = normalizeInventoryQueue(body.queue);
  const yearRange = normalizeText(body.yearRange, '').slice(0, 120);
  const model = normalizeText(body.model, '').slice(0, 180);
  const finish = normalizeText(body.finish, '').slice(0, 120);
  const repairNotes = normalizeText(body.repairNotes, '').slice(0, 12000);
  const originalListingDesc = normalizeText(body.originalListingDesc, '').slice(0, 12000);
  const videoUrl = (normalizeUrl(normalizeText(body.videoUrl, '')) || '').slice(0, 200);
  const saleTitle = normalizeText(body.saleTitle, '').slice(0, 200);
  const regularPrice = parseCurrencyAmount(body.regularPrice);
  const salePrice = parseCurrencyAmount(body.salePrice) ?? 0;
  const condition = normalizeText(body.condition, '').slice(0, 50);
  const allowShipping = toBooleanInput(body.allowShipping, false);
  const fixedShippingAmount = Math.max(0, parseCurrencyAmount(body.fixedShippingAmount) ?? 0);
  const metaStore = toBooleanInput(body.metaStore, false);
  const salesTaxIncluded = toBooleanInput(body.salesTaxIncluded, false);
  const saleDescription = normalizeText(body.saleDescription, '').slice(0, 12000);
  const clearance = toBooleanInput(body.clearance, false);
  const bullet1Text = normalizeText(body.bullet1Text, '').slice(0, 60);
  const bullet1Danger = toBooleanInput(body.bullet1Danger, false);
  const bullet1Highlight = toBooleanInput(body.bullet1Highlight, false);
  const bullet2Text = normalizeText(body.bullet2Text, '').slice(0, 60);
  const bullet2Danger = toBooleanInput(body.bullet2Danger, false);
  const bullet2Highlight = toBooleanInput(body.bullet2Highlight, false);
  const bullet3Text = normalizeText(body.bullet3Text, '').slice(0, 60);
  const bullet3Danger = toBooleanInput(body.bullet3Danger, false);
  const bullet3Highlight = toBooleanInput(body.bullet3Highlight, false);
  const bullet4Text = normalizeText(body.bullet4Text, '').slice(0, 60);
  const bullet4Danger = toBooleanInput(body.bullet4Danger, false);
  const bullet4Highlight = toBooleanInput(body.bullet4Highlight, false);
  const bullet5Text = normalizeText(body.bullet5Text, '').slice(0, 60);
  const bullet5Danger = toBooleanInput(body.bullet5Danger, false);
  const bullet5Highlight = toBooleanInput(body.bullet5Highlight, false);
  const bullet6Text = normalizeText(body.bullet6Text, '').slice(0, 60);
  const bullet6Danger = toBooleanInput(body.bullet6Danger, false);
  const bullet6Highlight = toBooleanInput(body.bullet6Highlight, false);
  const rawBarcode = normalizeText(body.barcode, '').trim();
  const barcodeInput = rawBarcode ? normalizeRequiredInventoryBarcode(rawBarcode) : { value: '', message: null };
  const barcode = barcodeInput.value;
  const purchasedDate = normalizeInventoryDate(body.purchasedDate);
  const unitPurchasePrice = parseCurrencyAmount(body.unitPurchasePrice);
  const mapPrice = parseCurrencyAmount(body.mapPrice);
  const privatePartyValue = parseCurrencyAmount(body.privatePartyValue) ?? 0;
  const miles = parseBoundedInt(body.miles, 0, 0, 1_000_000);
  const minutesSpent = parseBoundedInt(body.minutesSpent, 0, 0, 1_000_000);
  const shipCost = parseCurrencyAmount(body.shipCost) ?? 0;
  const purchaseNotes = normalizeText(body.purchaseNotes, '').slice(0, 4000);
  const aiAnalysisText = sanitizePatternLookupHtml(normalizeText(body.aiAnalysisText, '')).slice(0, 20000);
  const serialNumber = normalizeText(body.serialNumber, '').slice(0, 180);
  const weightLbs = normalizeText(body.weightLbs, '').slice(0, 10);
  const neckProfile = normalizeText(body.neckProfile, '').slice(0, 100);
  const neckThickness = normalizeText(body.neckThickness, '').slice(0, 100);
  const nutWidth = normalizeText(body.nutWidth, '').slice(0, 100);
  const width12Fret = normalizeText(body.width12Fret, '').slice(0, 100);
  const fretboardRadius = normalizeText(body.fretboardRadius, '').slice(0, 100);
  const twelveFretAction = normalizeText(body.twelveFretAction, '').slice(0, 100);
  const isActive = toBooleanInput(body.isActive, true);
  const isMarked = toBooleanInput(body.isMarked, false);
  const isPersonal = toBooleanInput(body.isPersonal, false);
  const isConsignment = toBooleanInput(body.isConsignment, false);
  const isRented = toBooleanInput(body.isRented, false);
  const isCustom = toBooleanInput(body.isCustom, false);
  const isSold = toBooleanInput(body.isSold, false);
  const forSaleRaw = toBooleanInput(body.forSale, false);
  const forSale = isSold ? false : forSaleRaw;
  const onlyInStore = toBooleanInput(body.onlyInStore, false);
  const salesChannelCcg = toBooleanInput(body.salesChannelCcg, forSale);
  const salesChannelCl = toBooleanInput(body.salesChannelCl, false);
  const fbListingId = normalizeText(body.fbListingId, '').slice(0, 200) || null;
  const clParsed = await clFieldsFromBody(body);
  if (clParsed && 'error' in clParsed) return jsonResponse({ message: clParsed.error }, 400);
  const clFields = clParsed?.fields;
  const offerUpParsed = offerUpFieldsFromBody(body);
  if (offerUpParsed && 'error' in offerUpParsed) return jsonResponse({ message: offerUpParsed.error }, 400);
  const salesChannelGearExchange = toBooleanInput(body.salesChannelGearExchange, false);
  const salesChannelOfferUp = toBooleanInput(body.salesChannelOfferUp, false);
  // System-managed (like Reverb/GX): on eBay exactly when an eBay listing is linked.
  const salesChannelEbay = Boolean(await dbGetEbayLink(Number.parseInt(recordId, 10), env));
  const salesChannelNextdoor = toBooleanInput(body.salesChannelNextdoor, false);
  const salesChannelOther = toBooleanInput(body.salesChannelOther, false);
  const soldAmount = parseCurrencyAmount(body.soldAmount);
  const qtySold = parseBoundedInt(body.qtySold, 1, 1, 1_000_000);
  const sellNotes = normalizeText(body.sellNotes, '').slice(0, 4000);
  const soldShipCostAccounted = toBooleanInput(body.soldShipCostAccounted, false);
  const subscriptionId = parseOptionalPositiveInt(body.subscriptionId);
  const saleUrl = normalizeText(body.saleUrl, '').slice(0, 150);
  const saleZip = normalizeText(body.saleZip, '').slice(0, 10);
  const storageLocationId = await resolveStorageLocationId(env, body, recordId);
  const soldChannel = normalizeText(body.soldChannel, '').slice(0, 100);
  const tagReprint = toBooleanInput(body.tagReprint, false);
  const merchantCenterCatCode = normalizeText(body.merchantCenterCatCode, '').slice(0, 50) || null;
  const salesChannelFields = {
    sales_channel_ccg: salesChannelCcg ? 1 : 0,
    sales_channel_cl: salesChannelCl ? 1 : 0,
    // sales_channel_reverb is not user-editable; it's derived below from the existing
    // reverb_listing_id, which only the Add to Reverb / Delete From Reverb action can change.
    sales_channel_reverb: 0,
    sales_channel_gear_exchange: salesChannelGearExchange ? 1 : 0,
    sales_channel_offerup: salesChannelOfferUp ? 1 : 0,
    sales_channel_ebay: salesChannelEbay ? 1 : 0,
    sales_channel_nextdoor: salesChannelNextdoor ? 1 : 0,
    sales_channel_other: salesChannelOther ? 1 : 0,
  };

  let imageUrls: string[];
  try {
    imageUrls = await ensureInventoryHostedImageUrls(imageEntriesInput.map((entry) => entry.url), env);
  } catch (error) {
    return jsonResponse({
      message:
        error instanceof Error ? `Unable to import inventory image: ${error.message}` : 'Unable to import inventory image.',
    }, 400);
  }

  if (!title) return jsonResponse({ message: 'Title is required.' }, 400);
  if (categoryId == null) return jsonResponse({ message: 'Category ID is required.' }, 400);
  if (barcodeInput.message) return jsonResponse({ message: barcodeInput.message }, 400);
  if (!purchasedDate) return jsonResponse({ message: 'Purchased date is required.' }, 400);
  if (isSold && quantity < 1) return jsonResponse({ message: 'Qty must be at least 1 when marking an item sold.' }, 400);
  if (isSold && qtySold > quantity) return jsonResponse({ message: 'Qty Sold cannot be greater than Qty.' }, 400);
  if (imageUrls.length < 1) return jsonResponse({ message: 'At least one image is required.' }, 400);
  const forSaleValidationError = validateForSaleInventoryFields({
    forSale,
    saleTitle,
    salePrice,
    regularPrice,
    condition,
    saleDescription,
    bulletTexts: [bullet1Text, bullet2Text, bullet3Text, bullet4Text, bullet5Text, bullet6Text],
    saleUrl,
    saleZip,
  });
  if (forSaleValidationError) return jsonResponse({ message: forSaleValidationError }, 400);
  if (imageUrls.length > INVENTORY_MAX_IMAGES) {
    return jsonResponse({ message: `You can upload up to ${INVENTORY_MAX_IMAGES} images.` }, 400);
  }
  if (!(await dbInventoryCategoryExists(categoryId, env))) {
    return jsonResponse({ message: 'Category ID is invalid.' }, 400);
  }
  if (secondaryCategoryId != null && !(await dbInventoryCategoryExists(secondaryCategoryId, env))) {
    return jsonResponse({ message: 'Secondary Category ID is invalid.' }, 400);
  }
  if (purchaseLotId != null && !(await dbPurchaseLotExists(purchaseLotId, env))) {
    return jsonResponse({ message: 'Purchase lot does not exist.' }, 400);
  }

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  salesChannelFields.sales_channel_reverb = (current as { reverbListingId?: unknown }).reverbListingId ? 1 : 0;
  // Like Reverb, the Gear Exchange flag is system-managed: it reflects whether a GX listing is linked.
  salesChannelFields.sales_channel_gear_exchange = (await dbGetGxLinkForItem(Number(recordId), env)) ? 1 : 0;
  // A sold item is no longer listed on the CCG site. (A partial-quantity sale puts the
  // remaining stock back to the user's CCG choice below.)
  if (isSold) salesChannelFields.sales_channel_ccg = 0;

  if (sourceListingId != null) {
    const alreadyLinked = await dbFindInventoryBySourceListingId(sourceListingId, env);
    if (alreadyLinked && String(alreadyLinked.id) !== recordId) {
      return jsonResponse({ message: 'This listing is already in inventory.' }, 400);
    }
  }

  const currentSaleUrl = normalizeText((current as { saleUrl?: unknown }).saleUrl, '');
  const saleUrlChanged = currentSaleUrl.trim().toLowerCase() !== saleUrl.trim().toLowerCase();
  if (saleUrlChanged) {
    const duplicateSaleUrl = await dbFindInventoryBySaleUrl(saleUrl, env, recordId);
    if (duplicateSaleUrl) {
      return jsonResponse({
        message: `Sale URL Slug is already used by ${duplicateSaleUrl.ccg_number || `inventory item ${duplicateSaleUrl.id}`}.`,
      }, 400);
    }
  }

  // If this item is live on Reverb and any field we actually send to Reverb changed, push the
  // update there BEFORE saving locally — if Reverb rejects it, the local save is aborted too so
  // CCG and Reverb never drift out of sync silently.
  const reverbListingIdForSync = (current as { reverbListingId?: unknown }).reverbListingId;
  if (reverbListingIdForSync) {
    const c = current as Record<string, unknown>;
    const currentImageUrls = Array.isArray(c.imageUrls) ? (c.imageUrls as string[]) : [];
    const reverbFieldsChanged = normalizeText(c.saleTitle, '') !== saleTitle
      || normalizeText(c.saleDescription, '') !== saleDescription
      || Number(c.salePrice ?? 0) !== salePrice
      || normalizeText(c.videoUrl, '') !== videoUrl
      || currentImageUrls.join('|') !== imageUrls.join('|')
      || normalizeText(c.brand, '') !== brand
      || normalizeText(c.model, '') !== model
      || normalizeText(c.yearRange, '') !== yearRange
      || normalizeText(c.finish, '') !== finish
      || Number(c.quantity ?? 0) !== quantity;
    const reverbShippingChanged = Boolean(c.allowShipping) !== allowShipping
      || (allowShipping && Number(c.fixedShippingAmount ?? 0) !== fixedShippingAmount);

    if (reverbFieldsChanged || reverbShippingChanged) {
      // Final-sale / Canada choices from the listing wizard, re-applied so a sync keeps them.
      const reverbOptions = await dbGetReverbListingOptions(recordId, env);
      const reverbImageUrls = imageUrls
        .map((url) => toReverbFetchableImageUrl(url, env))
        .filter((url): url is string => Boolean(url));
      const updatePayload = buildReverbListingUpdatePayload({
        saleTitle,
        saleDescription,
        salePrice,
        videoUrl,
        imageUrls: reverbImageUrls,
        brand,
        model,
        yearRange,
        finish,
        quantity,
      }, reverbOptions);
      // Shipping follows CCG's Allow Shipping / Shipping Price on flat-rate and free listings;
      // carrier-calculated (shipping profile) listings keep Reverb's rates.
      if (reverbShippingChanged) {
        const shippingMode = await fetchReverbShippingMode(String(reverbListingIdForSync), env);
        if (!shippingMode.ok) {
          const status = shippingMode.status >= 400 && shippingMode.status < 600 ? shippingMode.status : 502;
          return jsonResponse({ message: `Unable to sync shipping to Reverb: ${shippingMode.message}` }, status);
        }
        if (shippingMode.mode === 'manual') {
          updatePayload.shipping = buildReverbShippingPayload(
            allowShipping,
            fixedShippingAmount,
            reverbOptions?.shipsToCanada ? reverbOptions.canadaShippingCents : null,
          );
        }
      }
      const updateResult = await updateReverbListing(String(reverbListingIdForSync), updatePayload, env);
      if (!updateResult.ok) {
        const status = updateResult.status >= 400 && updateResult.status < 600 ? updateResult.status : 502;
        return jsonResponse({ message: `Unable to sync changes to Reverb: ${updateResult.message}` }, status);
      }
    }
  }

  // Same for Gear Exchange (fail-closed, before the local save).
  const gxSync = await syncGxListingOnSave(recordId, current as Record<string, unknown>, {
    id: recordId,
    saleTitle,
    saleDescription,
    salePrice,
    videoUrl,
    brand,
    yearRange,
    allowShipping,
    fixedShippingAmount,
    images: imageUrls.map((url, index) => ({
      url,
      isPrivate: index === 0 ? false : Boolean(imageEntriesInput.find((entry) => entry.url === url)?.isPrivate),
    })),
  }, env);
  if (!gxSync.ok) {
    return jsonResponse({ message: `Unable to sync changes to Gear Exchange: ${gxSync.message}` }, gxSync.status);
  }

  // Same for eBay (fail-closed, before the local save).
  const ebaySync = await syncEbayListingOnSave(recordId, current as Record<string, unknown>, {
    saleTitle,
    saleDescription,
    salePrice,
    quantity,
    brand,
    model,
    yearRange,
    finish,
    serialNumber,
    allowShipping,
    fixedShippingAmount,
    images: imageUrls.map((url, index) => ({
      url,
      isPrivate: index === 0 ? false : Boolean(imageEntriesInput.find((entry) => entry.url === url)?.isPrivate),
    })),
  }, env);
  if (!ebaySync.ok) {
    return jsonResponse({ message: `Unable to sync changes to eBay: ${ebaySync.message}` }, ebaySync.status);
  }

  const primaryImageUrl = imageUrls[0];
  const privacyByUrl = new Map(imageEntriesInput.map((entry) => [entry.url, entry.isPrivate]));
  const imageEntries = imageUrls.map((url, index) => ({
    url,
    isPrivate: index === 0 ? false : Boolean(privacyByUrl.get(url)),
  }));
  const previousForSale = Boolean((current as { forSale?: boolean }).forSale);
  const previousQueue = normalizeInventoryQueue((current as { queue?: unknown }).queue) || 'Triage';
  const previousForSaleDate = typeof (current as { forSaleDate?: unknown }).forSaleDate === 'string'
    ? ((current as { forSaleDate?: string }).forSaleDate || null)
    : null;
  const previousIsSold = Boolean((current as { isSold?: boolean }).isSold);
  const previousSoldDate = typeof (current as { soldDate?: unknown }).soldDate === 'string'
    ? ((current as { soldDate?: string }).soldDate || null)
    : null;
  const becameSold = !previousIsSold && isSold;

  // Item just got marked sold (e.g. it sold on FBM/in-store/CCG, not on Reverb) — if it's still
  // live on Reverb, end that listing so it can't also sell there, and clear the local link so
  // the Reverb checkbox reflects reality. Same fail-closed behavior as the other Reverb syncs:
  // if ending it fails, stop the save and surface the error rather than silently drifting.
  // A partial-quantity sale leaves stock for sale, so the listing stays up.
  if (becameSold && qtySold >= quantity) {
    const reverbListingIdToEnd = (current as { reverbListingId?: unknown }).reverbListingId;
    if (reverbListingIdToEnd) {
      const ended = await endReverbListing(String(reverbListingIdToEnd), env);
      if (!ended.ok) {
        const status = ended.status >= 400 && ended.status < 600 ? ended.status : 502;
        return jsonResponse({ message: `Unable to end the Reverb listing before marking sold: ${ended.message}` }, status);
      }
      const cleared = await dbSetInventoryReverbListingId(recordId, null, env);
      if (!cleared) {
        return jsonResponse({
          message: 'Ended the Reverb listing, but failed to clear the local link. Clear it manually before retrying.',
        }, 500);
      }
      salesChannelFields.sales_channel_reverb = 0;
    }
    const gxEnded = await endGxListingForItem(recordId, env);
    if (gxEnded.status === 'failed') {
      return jsonResponse({ message: `Unable to remove the Gear Exchange listing before marking sold: ${gxEnded.message}` }, 502);
    }
    if (gxEnded.status === 'ended') salesChannelFields.sales_channel_gear_exchange = 0;
    const ebayEnded = await endEbayListingForItem(Number.parseInt(recordId, 10), env);
    if (!ebayEnded.ok) {
      return jsonResponse({ message: `Unable to end the eBay listing before marking sold: ${ebayEnded.message}` }, 502);
    }
    salesChannelFields.sales_channel_ebay = 0;
  }

  const recordIdNum = Number.parseInt(recordId, 10);
  const currentPackageId = (current as { packageId?: number | null })?.packageId ?? null;
  const hasPackageChildren = await dbInventoryItemHasPackageChildren(recordIdNum, env);
  const packageCategoryId = await dbFindTopLevelPackageCategoryId(env);
  const isPackageRow = packageCategoryId != null && categoryId === packageCategoryId;
  if (quantity > 1 && (currentPackageId != null || hasPackageChildren || isPackageRow)) {
    return jsonResponse({ message: 'Packages and package items must have Qty 1.' }, 400);
  }
  const queue = !previousForSale && forSale
    ? 'For Sale'
    : previousForSale && !forSale
      ? 'To Sell'
      : (queueInput || previousQueue);

  if (becameSold && qtySold < quantity) {
    if (currentPackageId != null || hasPackageChildren) {
      return jsonResponse({ message: 'Package inventory cannot be partially sold by quantity.' }, 400);
    }
    const remainingQuantity = quantity - qtySold;
    const remainingForSaleDate = resolveToggleTimestamp({
      previousOn: previousForSale,
      nextOn: true,
      previousTimestamp: previousForSaleDate,
    });
    const remainingUpdateOk = await dbUpdateInventoryById(recordId, {
      image_url: primaryImageUrl,
      image_urls: imageUrls.join('\n'),
      title,
      quantity: remainingQuantity,
      category_id: categoryId,
      secondary_category_id: secondaryCategoryId,
      purchase_lot_id: purchaseLotId,
      brand: brand || null,
      queue: 'For Sale',
      year_range: yearRange || null,
      model: model || null,
      finish: finish || null,
      repair_notes: repairNotes || null,
      original_listing_desc: originalListingDesc || null,
      purchased_date: purchasedDate,
      unit_purchase_price: unitPurchasePrice,
      map_price: mapPrice,
      private_party_value: privatePartyValue,
      miles,
      minutes_spent: minutesSpent,
      ship_cost: shipCost,
      purchase_notes: purchaseNotes || null,
      ai_analysis_text: aiAnalysisText || null,
      serial_number: serialNumber || null,
      weight_lbs: weightLbs || null,
      neck_profile: neckProfile || null,
      neck_thickness: neckThickness || null,
      nut_width: nutWidth || null,
      width_12_fret: width12Fret || null,
      fretboard_radius: fretboardRadius || null,
      twelve_fret_action: twelveFretAction || null,
      storage_location_id: storageLocationId,
      is_active: isActive ? 1 : 0,
      is_marked: isMarked ? 1 : 0,
      is_personal: isPersonal ? 1 : 0,
      is_consignment: isConsignment ? 1 : 0,
      is_rented: isRented ? 1 : 0,
      is_custom: isCustom ? 1 : 0,
      for_sale: 1,
      only_in_store: onlyInStore ? 1 : 0,
      fb_listing_id: fbListingId,
      ...salesChannelFields,
      sales_channel_ccg: salesChannelCcg ? 1 : 0,
      for_sale_date: remainingForSaleDate,
      source_listing_id: sourceListingId,
      video_url: videoUrl || null,
      sale_title: saleTitle || null,
      regular_price: regularPrice,
      sale_price: salePrice,
      condition: condition || null,
      allow_shipping: allowShipping ? 1 : 0,
      sales_tax_included: salesTaxIncluded ? 1 : 0,
      sale_description: saleDescription || null,
      clearance: clearance ? 1 : 0,
      bullet_1_text: bullet1Text || null,
      bullet_1_danger: bullet1Danger ? 1 : 0,
      bullet_1_highlight: bullet1Highlight ? 1 : 0,
      bullet_2_text: bullet2Text || null,
      bullet_2_danger: bullet2Danger ? 1 : 0,
      bullet_2_highlight: bullet2Highlight ? 1 : 0,
      bullet_3_text: bullet3Text || null,
      bullet_3_danger: bullet3Danger ? 1 : 0,
      bullet_3_highlight: bullet3Highlight ? 1 : 0,
      bullet_4_text: bullet4Text || null,
      bullet_4_danger: bullet4Danger ? 1 : 0,
      bullet_4_highlight: bullet4Highlight ? 1 : 0,
      bullet_5_text: bullet5Text || null,
      bullet_5_danger: bullet5Danger ? 1 : 0,
      bullet_5_highlight: bullet5Highlight ? 1 : 0,
      bullet_6_text: bullet6Text || null,
      bullet_6_danger: bullet6Danger ? 1 : 0,
      bullet_6_highlight: bullet6Highlight ? 1 : 0,
      barcode: barcode || null,
      is_sold: 0,
      sold_date: null,
      sold_amount: null,
      sell_notes: null,
      sold_ship_cost_accounted: 0,
      subscription_id: subscriptionId ?? null,
      sale_url: saleUrl || null,
      sale_zip: saleZip || null,
      sold_channel: null,
      tag_reprint: tagReprint ? 1 : 0,
      merchant_center_cat_code: merchantCenterCatCode,
    }, env);
    if (!remainingUpdateOk) return jsonResponse({ message: 'Unable to update remaining inventory item.' }, 500);
    await dbSetInventorySoldAvailability(recordId, false, env);
    if (!(await dbReplaceInventoryImagesByItemIds([recordIdNum], imageEntries, env))) {
      return jsonResponse({ message: 'Unable to update remaining inventory item images.' }, 500);
    }
    if (!(await dbReplaceInventoryTagsByItemIds([recordIdNum], tags, env))) {
      return jsonResponse({ message: 'Unable to update remaining inventory item tags.' }, 500);
    }
    if (!(await dbUpsertInventoryAddtl(recordIdNum, { fixed_shipping_amount: fixedShippingAmount, meta_store: metaStore }, env))) {
      return jsonResponse({ message: 'Unable to update remaining inventory item shipping settings.' }, 500);
    }
    if (clFields && !(await dbSetInventoryClListing(recordIdNum, clFields, env))) {
      return jsonResponse({ message: 'Unable to update remaining inventory item Craigslist link.' }, 500);
    }
    if (offerUpParsed && !(await dbSetInventoryOfferUpListing(recordIdNum, offerUpParsed.offerUpListingId, env))) {
      return jsonResponse({ message: 'Unable to update remaining inventory item OfferUp link.' }, 500);
    }

    const soldCcgNumber = await generateUniqueCcgNumber(env);
    if (!soldCcgNumber) return jsonResponse({ message: 'Unable to generate sold item CCG Number. Please try again.' }, 500);
    const soldDate = new Date().toISOString();
    const soldInsert = await dbCreateInventoryItems({
      source_listing_id: null,
      ccg_number: soldCcgNumber,
      image_url: primaryImageUrl,
      image_urls: imageUrls.join('\n'),
      title,
      quantity: qtySold,
      category_id: categoryId,
      secondary_category_id: secondaryCategoryId,
      purchase_lot_id: purchaseLotId,
      brand: brand || null,
      queue,
      year_range: yearRange || null,
      model: model || null,
      finish: finish || null,
      repair_notes: repairNotes || null,
      original_listing_desc: originalListingDesc || null,
      video_url: videoUrl || null,
      sale_title: saleTitle || null,
      regular_price: regularPrice,
      sale_price: salePrice,
      condition: condition || null,
      allow_shipping: allowShipping ? 1 : 0,
      sales_tax_included: salesTaxIncluded ? 1 : 0,
      sale_description: saleDescription || null,
      clearance: clearance ? 1 : 0,
      bullet_1_text: bullet1Text || null,
      bullet_1_danger: bullet1Danger ? 1 : 0,
      bullet_1_highlight: bullet1Highlight ? 1 : 0,
      bullet_2_text: bullet2Text || null,
      bullet_2_danger: bullet2Danger ? 1 : 0,
      bullet_2_highlight: bullet2Highlight ? 1 : 0,
      bullet_3_text: bullet3Text || null,
      bullet_3_danger: bullet3Danger ? 1 : 0,
      bullet_3_highlight: bullet3Highlight ? 1 : 0,
      bullet_4_text: bullet4Text || null,
      bullet_4_danger: bullet4Danger ? 1 : 0,
      bullet_4_highlight: bullet4Highlight ? 1 : 0,
      bullet_5_text: bullet5Text || null,
      bullet_5_danger: bullet5Danger ? 1 : 0,
      bullet_5_highlight: bullet5Highlight ? 1 : 0,
      bullet_6_text: bullet6Text || null,
      bullet_6_danger: bullet6Danger ? 1 : 0,
      bullet_6_highlight: bullet6Highlight ? 1 : 0,
      barcode: barcode || null,
      purchased_date: purchasedDate,
      unit_purchase_price: unitPurchasePrice,
      map_price: mapPrice,
      private_party_value: privatePartyValue,
      miles,
      minutes_spent: minutesSpent,
      ship_cost: shipCost,
      purchase_notes: purchaseNotes || null,
      ai_analysis_text: aiAnalysisText || null,
      serial_number: serialNumber || null,
      weight_lbs: weightLbs || null,
      neck_profile: neckProfile || null,
      neck_thickness: neckThickness || null,
      nut_width: nutWidth || null,
      width_12_fret: width12Fret || null,
      fretboard_radius: fretboardRadius || null,
      twelve_fret_action: twelveFretAction || null,
      is_active: isActive ? 1 : 0,
      is_marked: 0,
      is_personal: isPersonal ? 1 : 0,
      is_consignment: isConsignment ? 1 : 0,
      is_rented: isRented ? 1 : 0,
      is_custom: isCustom ? 1 : 0,
      for_sale: 0,
      only_in_store: onlyInStore ? 1 : 0,
      ...salesChannelFields,
      // The sold copy was never listed anywhere itself; the FBM / Reverb listings stay with
      // the remaining stock.
      fb_listing_id: null,
      sales_channel_reverb: 0,
      sales_channel_ebay: 0,
      for_sale_date: null,
      is_sold: 1,
      sold_date: soldDate,
      sold_amount: soldAmount,
      sell_notes: sellNotes || null,
      sold_ship_cost_accounted: soldShipCostAccounted ? 1 : 0,
      // Bound without a fallback by dbCreateInventoryItems; leaving them out made D1 reject
      // the insert (undefined bind), so no partial-quantity sale ever completed.
      sale_url: saleUrl || null,
      sale_zip: saleZip || null,
      merchant_center_cat_code: merchantCenterCatCode,
    }, env);
    if (!soldInsert?.firstId) {
      // The remaining stock was already reduced above; put the quantity back so a failed
      // split doesn't silently lose a unit.
      await env.DB.prepare('UPDATE ccg_inventory_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .bind(quantity, recordIdNum).run()
        .catch((error: unknown) => console.error('Restoring quantity after failed split sale failed', { recordId, error }));
      logOrderError('inventory_save.sold_split_failed', { sourceInventoryItemId: recordId, restoredQuantity: quantity, qtySold });
      return jsonResponse({ message: 'Unable to create the sold copy of this item. Quantity was left unchanged.' }, 500);
    }
    const soldCloneOk = await dbUpdateInventoryById(soldInsert.firstId, {
      image_url: primaryImageUrl,
      image_urls: imageUrls.join('\n'),
      title,
      quantity: qtySold,
      category_id: categoryId,
      secondary_category_id: secondaryCategoryId,
      purchase_lot_id: purchaseLotId,
      brand: brand || null,
      queue,
      year_range: yearRange || null,
      model: model || null,
      finish: finish || null,
      repair_notes: repairNotes || null,
      original_listing_desc: originalListingDesc || null,
      purchased_date: purchasedDate,
      unit_purchase_price: unitPurchasePrice,
      map_price: mapPrice,
      private_party_value: privatePartyValue,
      miles,
      minutes_spent: minutesSpent,
      ship_cost: shipCost,
      purchase_notes: purchaseNotes || null,
      ai_analysis_text: aiAnalysisText || null,
      serial_number: serialNumber || null,
      weight_lbs: weightLbs || null,
      neck_profile: neckProfile || null,
      neck_thickness: neckThickness || null,
      nut_width: nutWidth || null,
      width_12_fret: width12Fret || null,
      fretboard_radius: fretboardRadius || null,
      twelve_fret_action: twelveFretAction || null,
      storage_location_id: storageLocationId,
      is_active: isActive ? 1 : 0,
      is_marked: 0,
      is_personal: isPersonal ? 1 : 0,
      is_consignment: isConsignment ? 1 : 0,
      is_rented: isRented ? 1 : 0,
      for_sale: 0,
      only_in_store: onlyInStore ? 1 : 0,
      ...salesChannelFields,
      // Same as the insert above: the sold copy carries no FBM / Reverb listing.
      fb_listing_id: null,
      sales_channel_reverb: 0,
      sales_channel_ebay: 0,
      for_sale_date: null,
      source_listing_id: null,
      video_url: videoUrl || null,
      sale_title: saleTitle || null,
      regular_price: regularPrice,
      sale_price: salePrice,
      condition: condition || null,
      allow_shipping: allowShipping ? 1 : 0,
      sales_tax_included: salesTaxIncluded ? 1 : 0,
      sale_description: saleDescription || null,
      clearance: clearance ? 1 : 0,
      bullet_1_text: bullet1Text || null,
      bullet_1_danger: bullet1Danger ? 1 : 0,
      bullet_1_highlight: bullet1Highlight ? 1 : 0,
      bullet_2_text: bullet2Text || null,
      bullet_2_danger: bullet2Danger ? 1 : 0,
      bullet_2_highlight: bullet2Highlight ? 1 : 0,
      bullet_3_text: bullet3Text || null,
      bullet_3_danger: bullet3Danger ? 1 : 0,
      bullet_3_highlight: bullet3Highlight ? 1 : 0,
      bullet_4_text: bullet4Text || null,
      bullet_4_danger: bullet4Danger ? 1 : 0,
      bullet_4_highlight: bullet4Highlight ? 1 : 0,
      bullet_5_text: bullet5Text || null,
      bullet_5_danger: bullet5Danger ? 1 : 0,
      bullet_5_highlight: bullet5Highlight ? 1 : 0,
      bullet_6_text: bullet6Text || null,
      bullet_6_danger: bullet6Danger ? 1 : 0,
      bullet_6_highlight: bullet6Highlight ? 1 : 0,
      barcode: barcode || null,
      is_sold: 1,
      sold_date: soldDate,
      sold_amount: soldAmount,
      sell_notes: sellNotes || null,
      sold_ship_cost_accounted: soldShipCostAccounted ? 1 : 0,
      subscription_id: subscriptionId ?? null,
      sale_url: saleUrl || null,
      sale_zip: saleZip || null,
      sold_channel: soldChannel || null,
      merchant_center_cat_code: merchantCenterCatCode,
      // Bound without a fallback by dbUpdateInventoryById; missing values made D1 reject it.
      is_custom: isCustom ? 1 : 0,
      tag_reprint: tagReprint ? 1 : 0,
    }, env);
    if (!soldCloneOk) {
      // Undo the split: retire the half-filled sold copy and put the stock back.
      await env.DB.batch([
        env.DB.prepare('UPDATE ccg_inventory_items SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .bind(Number(soldInsert.firstId)),
        env.DB.prepare('UPDATE ccg_inventory_items SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .bind(quantity, recordIdNum),
      ]).catch((error: unknown) => console.error('Undoing failed split sale failed', { recordId, error }));
      logOrderError('inventory_save.sold_split_failed', {
        sourceInventoryItemId: recordId,
        deactivatedSoldCopyId: soldInsert.firstId,
        restoredQuantity: quantity,
        qtySold,
      });
      return jsonResponse({ message: 'Unable to finish the sold copy of this item. Quantity was left unchanged.' }, 500);
    }
    await dbSetInventorySoldAvailability(soldInsert.firstId, true, env);
    if (!(await dbReplaceInventoryImagesByItemIds([Number(soldInsert.firstId)], imageEntries, env))) {
      return jsonResponse({ message: 'Sold inventory item was created, but its image records failed to save.' }, 500);
    }
    if (!(await dbReplaceInventoryTagsByItemIds([Number(soldInsert.firstId)], tags, env))) {
      return jsonResponse({ message: 'Sold inventory item was created, but its tags failed to save.' }, 500);
    }
    if (!(await dbUpsertInventoryAddtl(Number(soldInsert.firstId), { fixed_shipping_amount: fixedShippingAmount, meta_store: false }, env))) {
      return jsonResponse({ message: 'Sold inventory item was created, but its shipping settings failed to save.' }, 500);
    }

    await insertActivityLogBestEffort(env, {
      eventKey: 'inventory_marked_sold',
      eventText: `Inventory item ${title} partially sold`,
      eventUrl: buildAdminInventoryItemUrl(soldInsert.firstId),
      imageUrl: toAbsoluteSiteUrl(primaryImageUrl),
      entityType: 'inventory_item',
      entityId: soldInsert.firstId,
      metadata: {
        title,
        sourceInventoryId: recordId,
        quantitySold: qtySold,
        quantityRemaining: remainingQuantity,
        soldCcgNumber,
      },
    });

    return jsonResponse({
      ok: true,
      becameSold: true,
      splitSale: true,
      soldId: soldInsert.firstId,
      soldCcgNumber,
      quantitySold: qtySold,
      quantityRemaining: remainingQuantity,
    });
  }

  const updateOk = await dbUpdateInventoryById(recordId, {
    image_url: primaryImageUrl,
    image_urls: imageUrls.join('\n'),
    title,
    quantity,
    category_id: categoryId,
    secondary_category_id: secondaryCategoryId,
    purchase_lot_id: purchaseLotId,
    brand: brand || null,
    queue,
    year_range: yearRange || null,
    model: model || null,
    finish: finish || null,
    repair_notes: repairNotes || null,
    original_listing_desc: originalListingDesc || null,
    purchased_date: purchasedDate,
    unit_purchase_price: unitPurchasePrice,
    map_price: mapPrice,
    private_party_value: privatePartyValue,
    miles,
    minutes_spent: minutesSpent,
    ship_cost: shipCost,
    purchase_notes: purchaseNotes || null,
    ai_analysis_text: aiAnalysisText || null,
    serial_number: serialNumber || null,
    weight_lbs: weightLbs || null,
    neck_profile: neckProfile || null,
    neck_thickness: neckThickness || null,
    nut_width: nutWidth || null,
    width_12_fret: width12Fret || null,
    fretboard_radius: fretboardRadius || null,
    twelve_fret_action: twelveFretAction || null,
    storage_location_id: storageLocationId,
    is_active: isActive ? 1 : 0,
    is_marked: isMarked ? 1 : 0,
    is_personal: isPersonal ? 1 : 0,
    is_consignment: isConsignment ? 1 : 0,
    is_rented: isRented ? 1 : 0,
    is_custom: isCustom ? 1 : 0,
    for_sale: forSale ? 1 : 0,
    only_in_store: onlyInStore ? 1 : 0,
    fb_listing_id: fbListingId,
    ...salesChannelFields,
    for_sale_date: resolveToggleTimestamp({
      previousOn: previousForSale,
      nextOn: forSale,
      previousTimestamp: previousForSaleDate,
    }),
    source_listing_id: sourceListingId,
    video_url: videoUrl || null,
    sale_title: saleTitle || null,
    regular_price: regularPrice,
    sale_price: salePrice,
    condition: condition || null,
    allow_shipping: allowShipping ? 1 : 0,
    sales_tax_included: salesTaxIncluded ? 1 : 0,
    sale_description: saleDescription || null,
    clearance: clearance ? 1 : 0,
    bullet_1_text: bullet1Text || null,
    bullet_1_danger: bullet1Danger ? 1 : 0,
    bullet_1_highlight: bullet1Highlight ? 1 : 0,
    bullet_2_text: bullet2Text || null,
    bullet_2_danger: bullet2Danger ? 1 : 0,
    bullet_2_highlight: bullet2Highlight ? 1 : 0,
    bullet_3_text: bullet3Text || null,
    bullet_3_danger: bullet3Danger ? 1 : 0,
    bullet_3_highlight: bullet3Highlight ? 1 : 0,
    bullet_4_text: bullet4Text || null,
    bullet_4_danger: bullet4Danger ? 1 : 0,
    bullet_4_highlight: bullet4Highlight ? 1 : 0,
    bullet_5_text: bullet5Text || null,
    bullet_5_danger: bullet5Danger ? 1 : 0,
    bullet_5_highlight: bullet5Highlight ? 1 : 0,
    bullet_6_text: bullet6Text || null,
    bullet_6_danger: bullet6Danger ? 1 : 0,
    bullet_6_highlight: bullet6Highlight ? 1 : 0,
    barcode: barcode || null,
    is_sold: isSold ? 1 : 0,
    sold_date: resolveToggleTimestamp({
      previousOn: previousIsSold,
      nextOn: isSold,
      previousTimestamp: previousSoldDate,
    }),
    sold_amount: soldAmount,
    sell_notes: sellNotes || null,
    sold_ship_cost_accounted: soldShipCostAccounted ? 1 : 0,
    subscription_id: subscriptionId ?? null,
    sale_url: saleUrl || null,
    sale_zip: saleZip || null,
    sold_channel: soldChannel || null,
    tag_reprint: tagReprint ? 1 : 0,
    merchant_center_cat_code: merchantCenterCatCode,
  }, env);
  if (!updateOk) return jsonResponse({ message: 'Unable to update inventory item.' }, 500);
  await dbSetInventorySoldAvailability(recordId, isSold, env);
  if (!(await dbReplaceInventoryImagesByItemIds([Number.parseInt(recordId, 10)], imageEntries, env))) {
    return jsonResponse({ message: 'Unable to update inventory item images.' }, 500);
  }
  if (!(await dbReplaceInventoryTagsByItemIds([Number.parseInt(recordId, 10)], tags, env))) {
    return jsonResponse({ message: 'Unable to update inventory item tags.' }, 500);
  }
  if (!(await dbUpsertInventoryAddtl(Number.parseInt(recordId, 10), { fixed_shipping_amount: fixedShippingAmount, meta_store: metaStore }, env))) {
    return jsonResponse({ message: 'Unable to update inventory item shipping settings.' }, 500);
  }
  if (clFields && !(await dbSetInventoryClListing(Number.parseInt(recordId, 10), clFields, env))) {
    return jsonResponse({ message: 'Unable to update inventory item Craigslist link.' }, 500);
  }
  if (offerUpParsed && !(await dbSetInventoryOfferUpListing(Number.parseInt(recordId, 10), offerUpParsed.offerUpListingId, env))) {
    return jsonResponse({ message: 'Unable to update inventory item OfferUp link.' }, 500);
  }

  // Sold cascade logic
  if (becameSold) {
    const recordIdNum = Number.parseInt(recordId, 10);
    const currentRecord = await dbGetInventoryItem(recordId, env);
    const currentPackageId = (currentRecord as { packageId?: number | null })?.packageId ?? null;

    // Case 1: This item is a package — deactivate children
    try {
      await env.DB.prepare(
        `UPDATE ccg_inventory_items SET is_active = 0, for_sale = 0, updated_at = CURRENT_TIMESTAMP WHERE package_id = ?`
      ).bind(recordIdNum).run();
    } catch (error) {
      console.error('Failed to deactivate package children on sold', { error });
    }

    // Case 2: This item belongs to a package — handle package and siblings
    if (currentPackageId != null) {
      // Mark the package as sold and not for sale (but keep active)
      try {
        await env.DB.prepare(
          `UPDATE ccg_inventory_items SET is_sold = 1, for_sale = 0, sold_date = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND COALESCE(is_sold, 0) = 0`
        ).bind(currentPackageId).run();
      } catch (error) {
        console.error('Failed to mark parent package as sold', { error });
      }

      // Null out package_id for siblings still for sale, keep them active
      try {
        await env.DB.prepare(
          `UPDATE ccg_inventory_items SET package_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE package_id = ? AND id != ? AND COALESCE(for_sale, 0) = 1`
        ).bind(currentPackageId, recordIdNum).run();
      } catch (error) {
        console.error('Failed to unlink siblings from package', { error });
      }
    }
  }

  await insertActivityLogBestEffort(env, {
    eventKey: becameSold ? 'inventory_marked_sold' : 'inventory_updated',
    eventText: becameSold
      ? `Inventory item ${title} marked sold`
      : `Inventory item ${title} updated`,
    eventUrl: buildAdminInventoryItemUrl(recordId),
    imageUrl: toAbsoluteSiteUrl(primaryImageUrl),
    entityType: 'inventory_item',
    entityId: recordId,
    metadata: {
      title,
      soldBefore: previousIsSold,
      soldAfter: isSold,
    },
  });

  await dbSyncManualOrderAfterInventorySave(
    Number.parseInt(recordId, 10),
    { becameUnsold: previousIsSold && !isSold, isSold },
    env,
  );

  // Facebook has no API: if the item is on FBM and a synced field changed, queue an update for
  // the CCG Agent. Async and best-effort — it never blocks or fails this save.
  if (!isSold) {
    await queueFbmUpdateAfterSave(env, recordId, current as Record<string, unknown>, {
      saleTitle,
      saleDescription,
      salePrice,
      videoUrl,
      brand,
      model,
      yearRange,
      finish,
      quantity,
      allowShipping,
      fixedShippingAmount,
    });
  }

  return jsonResponse({ ok: true, becameSold, soldId: becameSold ? recordId : null });
}

export async function handleInventoryDelete(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const deleteIndex = parts.indexOf('delete');
  const recordId = deleteIndex > 0 ? parts[deleteIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const updatedCount = await dbDeactivateInventoryItemById(recordId, env);
  if (updatedCount < 1) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  return jsonResponse({ ok: true, updatedCount });
}

// Creates a Reverb listing (published, or a draft when the wizard says so) from the inventory item's existing
// for-sale fields plus the wizard's answers. See reverb-listing.ts for which payload fields
// are confirmed against Reverb's public API docs vs. best-guess.
export async function handleInventoryReverbAdd(request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('reverb-add');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }

  const wizard = parseReverbWizardInput(body);
  if (wizard.error) return jsonResponse({ message: wizard.error }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const record = current as Record<string, unknown>;
  if (record.reverbListingId) {
    return jsonResponse({ message: 'Item is already listed on Reverb.' }, 400);
  }

  const saleTitle = normalizeText(record.saleTitle, '');
  const saleDescription = normalizeText(record.saleDescription, '');
  const salePrice = typeof record.salePrice === 'number' ? record.salePrice : parseCurrencyAmount(record.salePrice);
  const brand = normalizeText(record.brand, '');
  const model = normalizeText(record.model, '');
  const condition = normalizeText(record.condition, '');
  const categoryPath = normalizeText(record.categoryPath, '') || normalizeText(record.categoryName, '');

  const imageRecords = Array.isArray(record.images)
    ? record.images as Array<{ url?: string; isPrivate?: boolean }>
    : [];
  const rawImageUrls = imageRecords.length
    ? imageRecords.filter((image) => !image.isPrivate).map((image) => image.url || '').filter(Boolean)
    : (Array.isArray(record.imageUrls) ? (record.imageUrls as string[]).filter(Boolean) : []);
  // Route Reverb's photo fetches through the bare-bones /img endpoint (no auth, no /api/
  // namespace, wide-open CORS) instead of /api/inventory-image — ruling out any interference
  // from that route's other layers while we diagnose why photos weren't attaching.
  const imageUrls = rawImageUrls
    .map((url) => toReverbFetchableImageUrl(url, env))
    .filter((url): url is string => Boolean(url));

  const missing: string[] = [];
  if (!saleTitle) missing.push('For Sale Title');
  if (!saleDescription) missing.push('Sale Description');
  if (!salePrice) missing.push('Sale Price');
  if (!imageUrls.length) missing.push('at least one public photo');
  if (!brand) missing.push('Brand');
  if (!model) missing.push('Model');
  if (!condition) missing.push('Condition');
  if (!categoryPath) missing.push('Category');
  if (missing.length) {
    return jsonResponse({
      message: `Fill these in on the item before listing on Reverb: ${missing.join(', ')}.`,
    }, 400);
  }

  // The wizard's pick, else the saved default for the item's CCG subcategory, else a guess.
  const explicitCategoryUuid = normalizeText(body.categoryUuid, '') || null;
  const categoryMatch = await resolveReverbCategoryForItem(record, explicitCategoryUuid, env);
  if (!categoryMatch) {
    return jsonResponse({
      message: `Couldn't match CCG category "${channelCategoryFor(record).path}" to a Reverb category. Pick one in the listing form.`,
    }, 400);
  }

  const payload = buildReverbListingPayload({
    saleTitle,
    saleDescription,
    salePrice: salePrice as number,
    videoUrl: normalizeText(record.videoUrl, ''),
    imageUrls,
    brand,
    model,
    yearRange: normalizeText(record.yearRange, ''),
    finish: normalizeText(record.finish, ''),
    condition,
    categoryPath,
    quantity: typeof record.quantity === 'number' ? record.quantity : 1,
  }, categoryMatch.uuid, wizard.value);

  const result = await createReverbListing(payload, env);
  if (!result.ok) {
    const status = result.status >= 400 && result.status < 600 ? result.status : 502;
    return jsonResponse({ message: result.message }, status);
  }

  const saved = await dbSetInventoryReverbListingId(recordId, result.listingId, env);
  const optionsSaved = await dbSaveReverbListingOptions(recordId, {
    finalSale: wizard.value?.finalSale ?? 'none',
    shipsToCanada: wizard.value?.shipsToCanada ?? false,
    canadaShippingCents: wizard.value?.canadaShippingAmount == null ? null : Math.round(wizard.value.canadaShippingAmount * 100),
  }, env);
  const ccgCategoryId = channelCategoryFor(record).ccgCategoryId;
  if (categoryMatch.source === 'explicit' && ccgCategoryId && toBooleanInput(body.saveCategoryDefault, true)) {
    await dbSetCcgCategoryReverbDefault(ccgCategoryId, categoryMatch.uuid, env);
  }
  if (!saved) {
    return jsonResponse({
      message: `Listed on Reverb (listing ${result.listingId}), but failed to save the link locally. Add it manually before retrying.`,
    }, 500);
  }

  // Not comparing photoCountReturned against imageUrls.length here: Reverb's create response is
  // an immediate acknowledgment ("we are processing your request..."), not the final state —
  // photos/inventory/etc. are populated by an async job afterward, so photoCountReturned is
  // always 0 at this point regardless of whether the photos actually attach. Check the listing
  // on reverb.com directly (after a short delay) to see the real outcome.
  return jsonResponse({
    ok: true,
    reverbListingId: result.listingId,
    webUrl: result.webUrl,
    photosSent: imageUrls.length,
    // The listing is live either way; without the saved options a later Save Changes sync
    // would drop the final-sale note / Canada rate.
    ...(optionsSaved ? {} : { warning: 'Listed, but the final-sale / Canada choices were not saved in CCG (run d1-add-international-shipping.sql). Editing the item may remove them from Reverb.' }),
  });
}

export async function handleInventoryReverbRemove(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('reverb-remove');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const reverbListingId = (current as { reverbListingId?: unknown }).reverbListingId;
  if (!reverbListingId) {
    return jsonResponse({ message: 'Item is not currently listed on Reverb.' }, 400);
  }

  const ended = await endReverbListing(String(reverbListingId), env);
  if (!ended.ok) {
    const status = ended.status >= 400 && ended.status < 600 ? ended.status : 502;
    return jsonResponse({ message: `Unable to end the Reverb listing: ${ended.message}` }, status);
  }

  const ok = await dbSetInventoryReverbListingId(recordId, null, env);
  if (!ok) {
    return jsonResponse({
      message: 'Ended the Reverb listing, but failed to clear the local link. Clear it manually before retrying.',
    }, 500);
  }
  return jsonResponse({ ok: true, reverbListingId: null });
}

// Sibling of handleInventoryReverbRemove, WITHOUT calling Reverb's API first — for a listing
// already confirmed gone on Reverb's side (Reverb auto-ends listings once they sell, and
// reverb-remove is deliberately fail-closed: if Reverb's own end-listing call fails, e.g.
// because it's already ended, it refuses to clear the local link, leaving it stuck). Used by
// the ccg-fbm-sync tool's delete_all_reverb.py for exactly that case (2026-09-20).
export async function handleInventoryReverbForceClear(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('reverb-force-clear');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if (!(current as { reverbListingId?: unknown }).reverbListingId) {
    return jsonResponse({ message: 'Item is not currently linked to a Reverb listing.' }, 400);
  }

  const ok = await dbSetInventoryReverbListingId(recordId, null, env);
  if (!ok) return jsonResponse({ message: 'Failed to clear the Reverb link.' }, 500);
  return jsonResponse({ ok: true, reverbListingId: null });
}

// Unlike Reverb, Facebook Marketplace has no public API to create/end a listing — these two
// handlers just persist/clear the caller-supplied listing id locally. Used by the ccg-fbm-sync
// tool (a local, developer-run script; see /ccg-fbm-sync/ARCHITECTURE.md) to link/unlink items.
export async function handleInventoryFbAdd(request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-add');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const fbListingId = normalizeText(body.fbListingId, '');
  if (!fbListingId) return jsonResponse({ message: 'Missing fbListingId.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if ((current as { fbListingId?: unknown }).fbListingId) {
    return jsonResponse({ message: 'Item is already linked to a Facebook Marketplace listing.' }, 400);
  }

  const ok = await dbSetInventoryFbListingId(recordId, fbListingId, env);
  if (!ok) return jsonResponse({ message: 'Failed to save the Facebook Marketplace link.' }, 500);
  return jsonResponse({ ok: true, fbListingId });
}

export async function handleInventoryFbRemove(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-remove');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if (!(current as { fbListingId?: unknown }).fbListingId) {
    return jsonResponse({ message: 'Item is not currently linked to a Facebook Marketplace listing.' }, 400);
  }

  const ok = await dbSetInventoryFbListingId(recordId, null, env);
  if (!ok) return jsonResponse({ message: 'Failed to clear the Facebook Marketplace link.' }, 500);
  return jsonResponse({ ok: true, fbListingId: null });
}

// Used by the ccg-fbm-sync tool's reconcile flow when a linked item's FB listing is no longer
// live and the user confirms it sold there. Mirrors handleReverbSyncSoldCommit's DB-side effect
// (dbMarkInventorySoldFromFbm), but with no external API to call first — FBM has none.
export async function handleInventoryFbMarkSold(request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-mark-sold');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);

  const ok = await dbMarkInventorySoldFromFbm(recordId, {
    soldDate: normalizeInventoryDate(body.soldDate) || currentDateYmd(),
    sellNotes: normalizeText(body.sellNotes, 'Marked sold via ccg-fbm-sync tool.').slice(0, 4000),
  }, env);
  if (!ok) return jsonResponse({ message: 'Failed to mark the item sold.' }, 500);
  // Best-effort: the sale already happened on FBM, so a GX failure is reported, not fatal.
  const gxEnded = await endGxListingForItem(recordId, env);
  return jsonResponse({ ok: true, gxWarning: gxEnded.status === 'failed' ? gxEnded.message : null });
}

// Used by the ccg-fbm-sync tool's reconcile flow — "skip permanently" on a CCG item that's
// for sale but intentionally not going on Facebook Marketplace (personal reasons, etc.).
// Not exposed in the admin UI yet by design (2026-09-13) — set/read via this endpoint only.
export async function handleInventoryFbExclude(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-exclude');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);

  const ok = await dbSetInventoryFbSyncState(recordId, 'excluded', env);
  if (!ok) return jsonResponse({ message: 'Failed to exclude the item from FBM sync.' }, 500);
  return jsonResponse({ ok: true, fbSyncState: 'excluded' });
}

// Used by ccg-fbm-sync/add_all.py: records which FB groups the item was posted to.
// Body: { fbGroups: 1 | 2 | 3 | 4 } — 1 music, 2 general, 3 all, 4 none.
export async function handleInventoryFbGroups(request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-groups');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const fbGroups = Number(body.fbGroups);
  if (![1, 2, 3, 4].includes(fbGroups)) return jsonResponse({ message: 'fbGroups must be 1, 2, 3 or 4.' }, 400);
  if (!(await dbGetInventoryItem(recordId, env))) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const ok = await dbSetInventoryFbGroups(Number.parseInt(recordId, 10), fbGroups, env);
  if (!ok) return jsonResponse({ message: 'Failed to save fb_groups.' }, 500);
  return jsonResponse({ ok: true, fbGroups });
}

// Inverse of handleInventoryFbExclude — clears fb_sync_state back to null. Used by the
// ccg-fbm-sync tool's Delete All mode to reset every item's exclusion flag as part of a full
// CCG/FBM resync, so nothing from before the reset is silently skipped by Add All or the
// regular ongoing sync tool afterward.
export async function handleInventoryFbInclude(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('fb-include');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);

  const ok = await dbSetInventoryFbSyncState(recordId, null, env);
  if (!ok) return jsonResponse({ message: 'Failed to reset the item’s FBM sync exclusion.' }, 500);
  return jsonResponse({ ok: true, fbSyncState: null });
}

// Temporary diagnostic — fetches the linked listing straight from Reverb so we can see the real
// field names Reverb settled on (shipping in particular isn't documented in their public API
// docs). Safe to remove once the shipping-field question is resolved.
export async function handleInventoryReverbDebug(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('reverb-debug');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const reverbListingId = (current as { reverbListingId?: unknown }).reverbListingId;
  if (!reverbListingId) return jsonResponse({ message: 'Item is not currently listed on Reverb.' }, 400);

  const response = await fetch(`${REVERB_SEARCH_API_URL}/${encodeURIComponent(String(reverbListingId))}`, {
    method: 'GET',
    headers: reverbRequestHeaders(env),
  });
  const text = await response.text();
  return new Response(text, {
    status: response.status,
    headers: { 'content-type': 'application/json' },
  });
}

// ---- Edit Reverb shipping on a live listing -----------------------------------------------
// GET  /api/inventory/:id/reverb-shipping  -> the listing's current shipping + saved options
// POST /api/inventory/:id/reverb-shipping  { mode: 'profile' | 'flat', profileId?, shipsToCanada,
//        canadaShippingAmount?, finalSale: 'none' | 'international' | 'all' }
// Updates the live listing in place (keeps its watchers and history). Flat mode always uses
// CCG's own Allow Shipping / Shipping Price for the US rate, so CCG stays the one place that
// price is set; Canada and the description notes come from this dialog and are saved so later
// Save Changes syncs keep them.

function inventoryIdFromPath(path: string, action: string): string {
  const parts = path.split('/').filter(Boolean);
  const index = parts.indexOf(action);
  return index > 0 ? parts[index - 1] : '';
}

export async function handleInventoryReverbShippingGet(_request: Request, path: string, env: Env): Promise<Response> {
  const recordId = inventoryIdFromPath(path, 'reverb-shipping');
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const current = await dbGetInventoryItem(recordId, env) as Record<string, unknown> | null;
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const listingId = normalizeText(current.reverbListingId, '');
  if (!listingId) return jsonResponse({ message: 'Item is not listed on Reverb.' }, 400);

  const [live, profiles, options] = await Promise.all([
    fetchReverbListingShipping(listingId, env),
    fetchReverbShippingProfiles(env).catch(() => []),
    dbGetReverbListingOptions(recordId, env),
  ]);
  if (!live.ok) {
    const status = live.status >= 400 && live.status < 600 ? live.status : 502;
    return jsonResponse({ message: live.message }, status);
  }
  const usRate = live.shipping.rates.find((rate) => rate.regionCode === 'US_CON');
  const caRate = live.shipping.rates.find((rate) => rate.regionCode === 'CA');
  const calculated = Boolean(live.shipping.profileId) || live.shipping.rates.some((rate) => rate.calculated);
  return jsonResponse({
    ok: true,
    listingId,
    mode: calculated ? 'profile' : (live.shipping.rates.length > 0 ? 'flat' : 'local'),
    profileId: live.shipping.profileId,
    usRateCents: usRate?.amountCents ?? null,
    canadaRateCents: caRate?.amountCents ?? null,
    otherRegions: live.shipping.rates.map((rate) => rate.regionCode).filter((code) => code && code !== 'US_CON' && code !== 'CA'),
    profiles,
    options: options ?? { finalSale: 'none', shipsToCanada: false, canadaShippingCents: null },
    ccg: {
      allowShipping: Boolean(current.allowShipping),
      shippingPrice: Number(current.fixedShippingAmount ?? 0) || 0,
    },
  });
}

export async function handleInventoryReverbShippingUpdate(request: Request, path: string, env: Env): Promise<Response> {
  const recordId = inventoryIdFromPath(path, 'reverb-shipping');
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const current = await dbGetInventoryItem(recordId, env) as Record<string, unknown> | null;
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const listingId = normalizeText(current.reverbListingId, '');
  if (!listingId) return jsonResponse({ message: 'Item is not listed on Reverb.' }, 400);

  const mode = normalizeText(body.mode, '');
  if (mode !== 'profile' && mode !== 'flat') return jsonResponse({ message: 'Choose a shipping profile or flat rate.' }, 400);
  const finalSale = parseFinalSaleScope(body.finalSale);
  const shipsToCanada = toBooleanInput(body.shipsToCanada, false);

  const payload: Record<string, unknown> = {};
  let canadaShippingCents: number | null = null;
  if (mode === 'profile') {
    const profileId = normalizeText(body.profileId, '');
    if (!profileId) return jsonResponse({ message: 'Choose a shipping profile.' }, 400);
    payload.shipping_profile_id = profileId;
  } else {
    const allowShipping = Boolean(current.allowShipping);
    if (!allowShipping) {
      return jsonResponse({ message: 'Turn on Allow Shipping (and set the Shipping Price) on the item first; flat rates use it for the US.' }, 400);
    }
    if (shipsToCanada) {
      const amount = parseCurrencyAmount(body.canadaShippingAmount);
      if (amount == null || amount < 0) return jsonResponse({ message: 'Enter the Canada shipping amount.' }, 400);
      canadaShippingCents = Math.round(amount * 100);
    }
    payload.shipping = buildReverbShippingPayload(true, Number(current.fixedShippingAmount ?? 0) || 0, canadaShippingCents);
    // Leaving a profile for flat rates: clear the profile so Reverb uses the rates sent.
    const live = await fetchReverbListingShipping(listingId, env);
    if (live.ok && live.shipping.profileId) payload.shipping_profile_id = null;
  }
  payload.description = toReverbDescriptionWithNotes(normalizeText(current.saleDescription, ''), { finalSale, shipsToCanada });

  const result = await updateReverbListing(listingId, payload, env);
  if (!result.ok) {
    const status = result.status >= 400 && result.status < 600 ? result.status : 502;
    return jsonResponse({ message: `Reverb didn't accept the change: ${result.message}` }, status);
  }

  const saved = await dbSaveReverbListingOptions(recordId, { finalSale, shipsToCanada, canadaShippingCents }, env);
  // Read it back so the dialog can confirm what Reverb actually has now.
  const after = await fetchReverbListingShipping(listingId, env);
  const nowProfile = after.ok ? after.shipping.profileId : null;
  const warnings: string[] = [];
  if (!saved) warnings.push('Reverb was updated, but CCG could not save these choices; a later Save Changes may drop them.');
  if (after.ok && mode === 'profile' && nowProfile !== normalizeText(body.profileId, '')) {
    warnings.push('Reverb accepted the update but the listing still shows a different shipping profile. Check it on reverb.com.');
  }
  if (after.ok && mode === 'flat' && nowProfile) {
    warnings.push('Reverb kept the listing on its shipping profile, so the flat rates may not apply. Check it on reverb.com.');
  }
  return jsonResponse({ ok: true, warning: warnings.join(' ') || null });
}

export async function handleReverbShippingProfiles(_request: Request, env: Env): Promise<Response> {
  const profiles = await fetchReverbShippingProfiles(env);
  return jsonResponse({ profiles });
}

// Temporary diagnostic — see fetchReverbOrderRaw in reverb-listing.ts.
export async function handleReverbOrderDebug(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('orderId') || '';
  if (!orderId) return jsonResponse({ message: 'Missing orderId query param.' }, 400);
  const result = await fetchReverbOrderRaw(orderId, env);
  return new Response(result.text, {
    status: result.status,
    headers: { 'content-type': 'application/json' },
  });
}

// Pulls the item's Reverb order (order number parsed out of Sell Notes — that's the only place
// it's recorded, since reverb_listing_id gets cleared once an item is marked sold), looks for a
// Reverb-purchased shipping label fee on it, and if found: decrements sold_amount by that
// amount, appends the adjustment to Sell Notes, and checks "Ship Cost Accounted".
export async function handleInventoryReverbShippingCheck(_request: Request, path: string, env: Env): Promise<Response> {
  const parts = path.split('/').filter(Boolean);
  const actionIndex = parts.indexOf('reverb-shipping-check');
  const recordId = actionIndex > 0 ? parts[actionIndex - 1] : '';
  if (!recordId) return jsonResponse({ message: 'Missing inventory ID.' }, 400);

  const current = await dbGetInventoryItem(recordId, env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const c = current as Record<string, unknown>;

  if (c.soldChannel !== 'Reverb') {
    return jsonResponse({ message: 'This item was not sold via Reverb.' }, 400);
  }
  if (c.soldShipCostAccounted) {
    return jsonResponse({ message: 'Shipping cost has already been accounted for on this item.' }, 400);
  }

  const sellNotes = typeof c.sellNotes === 'string' ? c.sellNotes : '';
  const orderMatch = sellNotes.match(/order #(\d+)/i);
  if (!orderMatch) {
    return jsonResponse({ message: 'Could not find a Reverb order number in Sell Notes for this item.' }, 400);
  }
  const orderId = orderMatch[1];

  const orderResult = await fetchReverbOrderRaw(orderId, env);
  if (orderResult.status < 200 || orderResult.status >= 300) {
    return jsonResponse({ message: `Unable to fetch Reverb order #${orderId} (HTTP ${orderResult.status}).` }, 502);
  }
  let orderData: unknown = null;
  try {
    orderData = orderResult.text ? JSON.parse(orderResult.text) : null;
  } catch {
    return jsonResponse({ message: 'Reverb returned a non-JSON response for the order.' }, 502);
  }
  const record = (orderData && typeof orderData === 'object') ? orderData as Record<string, unknown> : {};
  const orderRecord = (record.order && typeof record.order === 'object') ? record.order as Record<string, unknown> : record;

  const labelFee = extractShippingLabelFee(orderRecord);
  if (labelFee == null) {
    return jsonResponse({
      message: `No Reverb-purchased shipping label found on order #${orderId} yet (status: ${orderRecord.status ?? 'unknown'}, shipment_status: ${orderRecord.shipment_status ?? 'unknown'}). If you shipped this outside Reverb, just check "Ship Cost Accounted" and adjust the Sold Amount manually.`,
      orderKeys: Object.keys(orderRecord),
    }, 400);
  }
  if (labelFee <= 0) {
    return jsonResponse({ message: 'Reverb reports a $0 shipping label cost on this order — nothing to deduct.' }, 400);
  }

  const currentSoldAmount = typeof c.soldAmount === 'number' ? c.soldAmount : 0;
  const newSoldAmount = Math.max(0, currentSoldAmount - labelFee);
  const newSellNotes = `${sellNotes} Reverb shipping label: -$${labelFee.toFixed(2)}. Adjusted payout: $${newSoldAmount.toFixed(2)}.`.trim();

  const applied = await dbApplyReverbShippingLabelCost(recordId, {
    soldAmount: newSoldAmount,
    sellNotes: newSellNotes,
  }, env);
  if (!applied) return jsonResponse({ message: 'Found the shipping label cost, but failed to save the update.' }, 500);

  // Put the Reverb label on the item's order too, so it comes off the order's net payout.
  const itemOrderId = await dbFindOrderIdForInventoryItem(Number.parseInt(recordId, 10), env);
  if (itemOrderId) {
    await dbRecordReverbLabelOnOrder(itemOrderId, Math.round(labelFee * 100), orderRecord, env)
      .then(() => dbRecalculateManualOrderTotals(itemOrderId, env))
      .catch((error: unknown) => logOrderError('reverb_shipping_check.order_label_failed', { recordId, itemOrderId, ...describeError(error) }));
  }

  return jsonResponse({
    ok: true,
    labelFee,
    previousSoldAmount: currentSoldAmount,
    newSoldAmount,
    sellNotes: newSellNotes,
  });
}
