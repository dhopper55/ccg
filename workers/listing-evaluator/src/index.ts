import type { Env } from './env.js';
import { SHOP_BASE_PATH, SUPPORTED_ORIGINS } from './constants.js';
import { jsonResponse } from './utils/misc.js';

// Auth
import {
  withCors,
  requireAuth,
  isPublicApiPath,
} from './auth/middleware.js';
import {
  handleLogin,
  handleSession,
  handleLogout,
} from './auth/handlers.js';

// Serial
import {
  handleSerialDecodeEvent,
  handleDecodeRequest,
  handleDecodeEmailRequest,
} from './serial/handlers.js';
import {
  handleAdminV2SerialPatternTextList,
  handleAdminV2SerialPatternTextSave,
  handleAdminV2SerialPatternContextGenerate,
} from './admin/serial-patterns.js';
import {
  handleAdminV2SerialDecodes,
  handleAdminV2SerialDecodeBrandResponses,
  handleAdminV2SerialDecodeLookupVolume,
  handleAdminV2SerialDecodeDailyVolume,
  handleAdminV2SerialDecodeDevHandoff,
  handleAdminV2SerialDecodeEvaluatedUpdate,
  handleAdminV2SerialDecodeRunAnalysis,
  handleAdminV2SerialDecodeDelete,
} from './admin/serial-decodes-handlers.js';

// Listings
import {
  handleList,
  handleGetListing,
  handleArchiveListing,
  handleSaveListing,
  handleGetListingDebug,
  handleReprocessListing,
  handleMapListings,
  handleMapsConfig,
  handlePurgeOldListings,
  handleAdminV2GetListing,
  handleAdminV2ListingAiAnalysisSave,
} from './listings/handlers.js';
import { handleCustomListingSubmit } from './listings/handlers2.js';
import { handleSubmit } from './listings/submit.js';
import {
  handleCustomImage,
  handleListingImage,
  handleImageProxy,
} from './listings/images.js';

// Inventory
import {
  handleInventoryList,
  handleInventorySummary,
  handleInventoryNextCcgNumber,
} from './inventory/handlers.js';
import {
  handleInventoryCreate,
  handleInventoryGet,
  handleInventoryPackageCreate,
} from './inventory/crud.js';
import {
  handleInventoryUpdate,
  handleInventoryDelete,
  handleInventoryReverbAdd,
  handleInventoryReverbShippingGet,
  handleInventoryReverbShippingUpdate,
  handleInventoryReverbRemove,
  handleInventoryReverbForceClear,
  handleInventoryFbAdd,
  handleInventoryFbRemove,
  handleInventoryFbMarkSold,
  handleInventoryFbExclude,
  handleInventoryFbGroups,
  handleInventoryFbInclude,
  handleInventoryReverbDebug,
  handleReverbShippingProfiles,
  handleReverbOrderDebug,
  handleInventoryReverbShippingCheck,
} from './inventory/crud2.js';
import { handleFbIgnoreListGet, handleFbIgnoreListPost } from './inventory/fb-ignore-list.js';
import { EBAY_ACCOUNT_DELETION_PATH, EBAY_OAUTH_CALLBACK_PATH } from './ebay/config.js';
import { handleEbayAccountDeletion } from './ebay/account-deletion.js';
import { handleEbayConnect, handleEbayOAuthCallback, handleEbayDisconnect } from './ebay/auth.js';
import { handleEbayStatus, handleEbaySettingsSave, handleEbayCreateLocation, handleEbayTaxonomy } from './ebay/settings.js';
import { handleEbayPrepare, handleEbayAdd, handleEbayRemove, handleEbaySyncSold } from './ebay/listing.js';
import {
  handleInventoryClLink,
  handleInventoryClRemove,
  handleInventoryClMarkSold,
  handleInventoryClExclude,
  handleInventoryClInclude,
  handleClIgnoreListGet,
  handleClIgnoreListPost,
} from './inventory/craigslist.js';
import {
  handleInventoryOfferUpLink,
  handleInventoryOfferUpRemove,
  handleInventoryOfferUpMarkSold,
  handleInventoryOfferUpExclude,
  handleInventoryOfferUpInclude,
  handleOfferUpIgnoreListGet,
  handleOfferUpIgnoreListPost,
} from './inventory/offerup.js';
import { handleReverbSyncSoldDryRun, handleReverbSyncSoldCommit } from './inventory/reverb-sync.js';
import {
  handleInventoryImage,
  handleInventoryImageUpload,
  handleInventoryImageImport,
  handlePublicImageBytes,
} from './inventory/images.js';
import {
  handleAdminV2InventoryCategories,
  handleAdminV2InventoryCategoryCreate,
  handleAdminV2InventoryCategoryUpdate,
  handleAdminV2InventoryCategoryDelete,
} from './inventory/categories.js';
import {
  handleAdminV2PurchaseLots,
  handleAdminV2PurchaseLotCreate,
  handleAdminV2PurchaseLotUpdate,
  handleAdminV2PurchaseLotItems,
} from './inventory/purchased-lots.js';
import { handleAdminV2InventoryPhotoAnalysis } from './ai/inventory-photo-analysis.js';
import {
  handleAdminV2InventorySubscriptions,
  handleAdminV2InventoryCustomTemplate,
  handleAdminV2InventoryReframe,
  handleAdminV2InventoryUnmarkAll,
  handleAdminV2InventoryBackfillBarcodes,
  handleAdminV2InventoryMergeMarked,
  handleAdminV2InventoryMarkUpdate,
  handleAdminV2InventoryClearTagReprint,
  handleAdminV2InventoryEvalNext,
  handleAdminV2InventoryLabelsPdf,
  handleAdminV2InventoryLabelsPdfPost,
} from './admin/inventory.js';

// Orders
import {
  handleAdminV2Orders,
  handleAdminV2OrderDetail,
  handleAdminV2OrderStatusFlagsUpdate,
  handleAdminV2OrderRefund,
  handleAdminV2OrderRollback,
  handleAdminV2ReconcileStripeCheckoutOrders,
} from './orders/handlers.js';
import { handleStripeWebhook } from './orders/webhook.js';
import { handleAdminV2OrderConfirmationEmailTest, handleAdminV2BrevoMarketingSubscribe, handlePublicEmailSignup } from './orders/email.js';
import { handleAdminV2OrderAccountFunds } from './orders/funds.js';

// Shop
import {
  handleShopCategories,
  handleShopProducts,
  handleShopProductSearch,
  handleShopProductDetailBySlug,
  handleShopProductDetail,
  handleShopSettings,
  handleShopNewsletterSubscribe,
} from './shop/handlers.js';
import {
  handleSitemap,
  handleRobotsTxt,
  handleShopPageRequest,
} from './shop/sitemap.js';
import {
  handleGoogleMerchantFeed,
  handleGoogleLocalInventoryFeed,
  handleShopReceiptTemplate,
} from './shop/merchant.js';
import { handleMetaStoreFeed } from './shop/meta-feed.js';
import { handleShopSitemapProducts } from './shop/sitemap.js';
import {
  handleShopAssociateModeStatus,
  handleShopAssociateModeEnable,
  handleShopAssociateModeDisable,
} from './shop/associate.js';
import { handleShopAnalyticsEvent } from './shop/analytics.js';
import {
  handleShopCreateCheckoutSession,
  handleShopCreateCashOrder,
  handleShopOrderReceipt,
} from './shop/checkout.js';
import {
  handleShopCreateTerminalPayment,
  handleShopTerminalPaymentStatus,
  handleShopTerminalPaymentCancel,
} from './shop/checkout-terminal.js';

// Payment Links
import {
  handleAdminV2PaymentLinks,
  handleAdminV2PaymentLinkMarkedItems,
  handleAdminV2PaymentLinkCreate,
  handleAdminV2PaymentLinkDeactivate,
} from './payment-links/handlers.js';
import {
  handleAdminV2ManualOrderCreate,
  handleAdminV2OrderPicker,
  handleAdminV2OrderAttachItem,
  handleAdminV2InventoryItemOrder,
} from './orders/manual.js';
import {
  handleAdminV2OrderShippingQuote,
  handleAdminV2OrderShippingManual,
  handleAdminV2OrderShippingBuy,
  handleAdminV2OrderShippingLabel,
  handleAdminV2OrderShippingInvoice,
  handleAdminV2OrderShippingReverbPush,
  handleAdminV2OrderShippingGxPush,
  handleAdminV2ShippingTemplates,
  handleAdminV2ShippingTemplateCreate,
  handleAdminV2EasyPostConfig,
  handleAdminV2EasyPostConfigUpdate,
} from './orders/shipping.js';

// MFR Orders
import {
  handleAdminV2MfrOrders,
  handleAdminV2MfrOrderCreate,
  handleAdminV2MfrOrderFiles,
  handleAdminV2MfrOrderFileUpload,
  handleAdminV2MfrOrderFileOpen,
  handleAdminV2MfrOrderFileDelete,
} from './mfr-orders/handlers.js';

// Advertising Flyers
import {
  handleAdminV2AdvertisingFlyersList,
  handleAdminV2AdvertisingFlyersLookup,
  handleAdminV2AdvertisingFlyersCreate,
  handleAdminV2AdvertisingFlyersDelete,
  handleAdminV2AdvertisingFlyersUpdate,
} from './admin/advertising-flyers.js';

// System
import {
  handleAdminV2StripeConfig,
  handleAdminV2StripeConfigUpdate,
  handleAdminV2VacationModeConfig,
  handleAdminV2VacationModeConfigUpdate,
  handleAdminV2V2DecodeConfig,
  handleAdminV2V2DecodeConfigUpdate,
  handleAdminV2SystemSettings,
  handleAdminV2SystemSettingsUpdate,
} from './system/handlers.js';

// dncbudget System panel — see dncbudget-spec.md §9
import {
  handleDncBudgetSystemPlaidTransactions,
  handleDncBudgetSystemSmsQuota,
  handleDncBudgetSystemSendTestSms,
  handleDncBudgetSystemRunSync,
  handleDncBudgetSendLaunchAnnouncement,
} from './dncbudget/system-routes.js';

// dncbudget public (unauthenticated) route — see dncbudget-spec.md §7
import { handleDncBudgetPublicAnalysis } from './dncbudget/public-routes.js';

// dncbudget data layer — see dncbudget-spec.md §9
import {
  handleDncBudgetMonthsList,
  handleDncBudgetSetTotalIn,
  handleDncBudgetTransactionsList,
  handleDncBudgetTransactionPatch,
  handleDncBudgetTransactionIgnore,
  handleDncBudgetMarkExpected,
  handleDncBudgetLogCharge,
  handleDncBudgetCategoriesList,
  handleDncBudgetCategoryCreate,
} from './dncbudget/data-routes.js';

// Admin Dashboard
import {
  handleAdminV2DashboardSummary,
  handleAdminV2DashboardProfitTrend,
  handleAdminV2DashboardInventoryAging,
  handleAdminV2DashboardInventoryByCategory,
  handleAdminV2DashboardRecentSales,
  handleAdminV2DashboardOldestInventory,
} from './admin/dashboard-handlers.js';

// Admin Analytics
import {
  handleAdminV2ActivityLog,
  handleAdminV2ShopStatistics,
  handleAdminV2ShopStatisticDelete,
} from './admin/analytics.js';

// Admin Search
import { handleAdminV2Search } from './admin/search.js';
import { handleInventoryImageOrphans } from './admin/r2-orphans.js';
import { handleAdminV2GxProbe, handleAdminV2GxRaw } from './gx/probe.js';
import { handleInventoryReverbPreview } from './inventory/reverb-categories.js';
import { handleAdminV2ChannelCategoryAudit } from './inventory/channel-category-audit.js';
import {
  handleInventoryGxPreview,
  handleInventoryGxAdd,
  handleInventoryGxPublish,
  handleInventoryGxStatus,
  handleInventoryGxRemove,
  handleAdminV2GxReference,
} from './gx/handlers.js';
import {
  handleGxWebhook,
  handleAdminV2GxWebhookConfig,
  handleAdminV2GxWebhookEvents,
  handleAdminV2GxSyncSold,
  handleAdminV2GxStatus,
} from './gx/webhook.js';

// UPC
import {
  handleAdminV2UpcLookup,
  handleAdminV2BarcodeLookup,
} from './upc/handlers.js';

// Guitar Eval
import {
  handlePublicGuitarEvalReport,
  handleAdminV2ValueReports,
  handleAdminV2ValueReportItem,
  handleAdminV2ValueReportFulfilledUpdate,
  handleAdminV2ValueReportDelete,
  handleAdminV2GenerateReport,
  handleAdminV2ValueReportSendAltEmail,
  handleAdminV2ValueReportGeneratePdf,
} from './guitar-eval/handlers.js';
import {
  handleGuitarEvaluationSubmit,
  handleGuitarEvaluationUpdate,
  handleGuitarEvaluationUploadImages,
  handleGuitarEvaluationImage,
  handleGuitarEvaluationPaymentIntent,
  handleGuitarEvaluationConfirmPayment,
  handleGuitarEvaluationValidateCoupon,
  handleGuitarEvaluationStatus,
} from './guitar-eval/payment.js';
import { runGuitarEvalReportGeneration } from './guitar-eval/report.js';
import { handleRepairQuoteRequest, handleRepairQuoteImage } from './repair-quotes/handler.js';
import { handleContactMessageRequest, handleContactMessageImage } from './contact-messages/handler.js';
import {
  handleAdminV2AuthenticityDraftSave,
  handleAdminV2AuthenticityPreview,
  handleAdminV2AuthenticitySend,
  handleAdminV2AuthenticityAiPolish,
  handleAdminV2AuthenticityParseChecklist,
} from './guitar-eval/authenticity-report.js';

// Apify
import {
  handleWebhook,
  handleYoutubeVideos,
} from './apify/handlers.js';
import { handleMcpHost, isMcpRequest } from './eval/router.js';
import { handleEvalAdminRequest, isEvalAdminPath } from './eval/admin-handlers.js';
import { handleAgentAdminRequest, handleAgentApiRequest, isAgentAdminPath, isAgentApiPath } from './agent/handlers.js';
import { handleShareEval, SHARE_EVAL_PATH } from './eval/share.js';
import { handleStorageLocationsList, STORAGE_LOCATIONS_PATH } from './inventory/storage-locations.js';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // CCG Eval connector host (mcp.coalcreekguitars.com): its own OAuth and MCP endpoints,
    // fully separate from the www routes below.
    if (isMcpRequest(env, new URL(request.url))) {
      return handleMcpHost(request, env);
    }

    if (request.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), request, env);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
      return handleSitemap(env);
    }

    if (path === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      return handleRobotsTxt();
    }

    const publicImageMatch = path.match(/^\/api\/img\/(.+)$/);
    if (publicImageMatch && (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS')) {
      return handlePublicImageBytes(request, decodeURIComponent(publicImageMatch[1]), env);
    }

    if (
      (path === SHOP_BASE_PATH || path.startsWith(`${SHOP_BASE_PATH}/`)) &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      return handleShopPageRequest(request, env);
    }

    if (path === '/api/login' && request.method === 'POST') {
      const response = await handleLogin(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/session' && request.method === 'GET') {
      const response = await handleSession(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/logout' && request.method === 'POST') {
      const response = await handleLogout();
      return withCors(response, request, env);
    }

    // CCG Agent (local always-on tool) authenticates with its own per-instance key, not an admin session.
    if (isAgentApiPath(path)) {
      return handleAgentApiRequest(request, env, path, ctx);
    }

    // Gear Exchange webhooks authenticate with their own bearer token, not an admin session.
    if (path === '/api/gx/webhook' && request.method === 'POST') {
      return handleGxWebhook(request, env);
    }

    // eBay Marketplace Account Deletion (public; eBay's challenge uses EBAY_VERIFICATION_TOKEN).
    if (path === EBAY_ACCOUNT_DELETION_PATH) {
      return handleEbayAccountDeletion(request, env);
    }

    // "Eval in CCG" iOS share shortcut: its own bearer token (SHARE_TOKEN), not an admin session.
    if (path === SHARE_EVAL_PATH && request.method === 'POST') {
      return handleShareEval(request, env, ctx);
    }

    if (path === '/api/stripe/webhook' && request.method === 'POST') {
      return handleStripeWebhook(request, env);
    }

    if (path === '/api/stripe/webhook/sandbox' && request.method === 'POST') {
      return handleStripeWebhook(request, env, true);
    }

    const guitarEvalReportMatch = path.match(/^\/api\/guitar-eval-report\/([0-9a-f-]+)$/i);
    if (guitarEvalReportMatch && request.method === 'GET') {
      return handlePublicGuitarEvalReport(guitarEvalReportMatch[1], env);
    }

    if (path === '/api/email-signup' && request.method === 'POST') {
      const response = await handlePublicEmailSignup(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/repair-quote-request' && request.method === 'POST') {
      const response = await handleRepairQuoteRequest(request, env);
      return withCors(response, request, env);
    }

    const repairQuoteImageMatch = path.match(/^\/api\/repair-quote-image\/(.+)$/);
    if (repairQuoteImageMatch && request.method === 'GET') {
      const response = await handleRepairQuoteImage(request, decodeURIComponent(repairQuoteImageMatch[1]), env);
      return withCors(response, request, env);
    }

    if (path === '/api/contact-message-request' && request.method === 'POST') {
      const response = await handleContactMessageRequest(request, env);
      return withCors(response, request, env);
    }

    const contactMessageImageMatch = path.match(/^\/api\/contact-message-image\/(.+)$/);
    if (contactMessageImageMatch && request.method === 'GET') {
      const response = await handleContactMessageImage(request, decodeURIComponent(contactMessageImageMatch[1]), env);
      return withCors(response, request, env);
    }

    if (path.startsWith('/api/') && !isPublicApiPath(path)) {
      const authResponse = await requireAuth(request, env, path);
      if (authResponse) {
        return withCors(authResponse, request, env);
      }
    }

    // CCG Agent admin: instances/keys, job queue, logs, desired version (admin login only).
    if (isAgentAdminPath(path)) {
      const response = await handleAgentAdminRequest(request, env, path);
      if (response) return withCors(response, request, env);
    }

    // CCG Eval: focus pings, evaluation polling, Undo and draft linking (admin login only).
    if (isEvalAdminPath(path)) {
      const response = await handleEvalAdminRequest(request, env, path);
      if (response) return withCors(response, request, env);
    }

    if (path === STORAGE_LOCATIONS_PATH && request.method === 'GET') {
      const response = await handleStorageLocationsList(env);
      return withCors(response, request, env);
    }

    // Public shop endpoints
    if (path === '/api/shop/associate-mode' && request.method === 'GET') {
      const response = await handleShopAssociateModeStatus(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/associate-mode' && request.method === 'POST') {
      const response = await handleShopAssociateModeEnable(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/associate-mode' && request.method === 'DELETE') {
      const response = handleShopAssociateModeDisable();
      return withCors(response, request, env);
    }

    if (path === '/api/shop/settings' && request.method === 'GET') {
      const response = await handleShopSettings(env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/categories' && request.method === 'GET') {
      const response = await handleShopCategories(env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/products' && request.method === 'GET') {
      const response = await handleShopProducts(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/product-search' && request.method === 'GET') {
      const response = await handleShopProductSearch(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/sitemap-products' && request.method === 'GET') {
      const response = await handleShopSitemapProducts(env);
      return withCors(response, request, env);
    }

    if (
      (path === '/api/shop/google-merchant-feed.xml' || path === '/google-merchant-feed.xml') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const response = await handleGoogleMerchantFeed(env);
      return withCors(response, request, env);
    }

    if (
      (path === '/api/shop/google-local-inventory.xml' || path === '/feeds/google-local-inventory.xml') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const response = await handleGoogleLocalInventoryFeed(env);
      return withCors(response, request, env);
    }

    if (
      (path === '/api/shop/meta-feed.csv' || path === '/feeds/meta.csv') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const response = await handleMetaStoreFeed(env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/analytics/event' && request.method === 'POST') {
      const response = await handleShopAnalyticsEvent(request, env);
      return withCors(response, request, env);
    }

    const shopReceiptTemplateMatch = path.match(/^\/api\/shop\/receipt-templates\/([^/]+)$/);
    if (shopReceiptTemplateMatch && request.method === 'GET') {
      const templateCode = decodeURIComponent(shopReceiptTemplateMatch[1]);
      const response = await handleShopReceiptTemplate(templateCode, env);
      return withCors(response, request, env);
    }

    const shopProductBySlugMatch = path.match(/^\/api\/shop\/products\/by-slug\/([^/]+)$/);
    if (shopProductBySlugMatch && request.method === 'GET') {
      const slug = decodeURIComponent(shopProductBySlugMatch[1]);
      const response = await handleShopProductDetailBySlug(slug, request, env);
      return withCors(response, request, env);
    }

    const shopProductDetailMatch = path.match(/^\/api\/shop\/products\/(\d+)$/);
    if (shopProductDetailMatch && request.method === 'GET') {
      const response = await handleShopProductDetail(Number(shopProductDetailMatch[1]), request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/newsletter' && request.method === 'POST') {
      const response = await handleShopNewsletterSubscribe(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/guitar-evaluation' && request.method === 'POST') {
      const response = await handleGuitarEvaluationSubmit(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/guitar-evaluation/payment-intent' && request.method === 'POST') {
      const response = await handleGuitarEvaluationPaymentIntent(request, env);
      return withCors(response, request, env);
    }
    if (path === '/api/guitar-evaluation/confirm-payment' && request.method === 'POST') {
      const response = await handleGuitarEvaluationConfirmPayment(request, env);
      return withCors(response, request, env);
    }
    if (path === '/api/guitar-evaluation/validate-coupon' && request.method === 'POST') {
      const response = await handleGuitarEvaluationValidateCoupon(request, env);
      return withCors(response, request, env);
    }

    const guitarEvalUploadMatch = path.match(/^\/api\/guitar-evaluation\/([0-9a-fA-F-]{36})\/upload-images$/);
    if (guitarEvalUploadMatch && request.method === 'POST') {
      const response = await handleGuitarEvaluationUploadImages(request, guitarEvalUploadMatch[1], env);
      return withCors(response, request, env);
    }

    const guitarEvalUpdateMatch = path.match(/^\/api\/guitar-evaluation\/([0-9a-fA-F-]{36})$/);
    if (guitarEvalUpdateMatch && request.method === 'PATCH') {
      const response = await handleGuitarEvaluationUpdate(request, guitarEvalUpdateMatch[1], env);
      return withCors(response, request, env);
    }

    const guitarEvalStatusMatch = path.match(/^\/api\/guitar-evaluation\/([0-9a-fA-F-]{36})\/status$/);
    if (guitarEvalStatusMatch && request.method === 'GET') {
      const response = await handleGuitarEvaluationStatus(guitarEvalStatusMatch[1], env);
      return withCors(response, request, env);
    }

    if (path === '/api/guitar-evaluation-image' && request.method === 'GET') {
      const response = await handleGuitarEvaluationImage(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/youtube/videos' && request.method === 'GET') {
      const response = await handleYoutubeVideos();
      return withCors(response, request, env);
    }

    if (path === '/api/shop/orders/create-checkout-session' && request.method === 'POST') {
      const response = await handleShopCreateCheckoutSession(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/orders/create-terminal-payment' && request.method === 'POST') {
      const response = await handleShopCreateTerminalPayment(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/shop/orders/create-cash-order' && request.method === 'POST') {
      const response = await handleShopCreateCashOrder(request, env);
      return withCors(response, request, env);
    }

    const shopTerminalPaymentCancelMatch = path.match(/^\/api\/shop\/orders\/([^/]+)\/terminal-payment\/cancel$/);
    if (shopTerminalPaymentCancelMatch && request.method === 'POST') {
      const orderId = decodeURIComponent(shopTerminalPaymentCancelMatch[1]);
      const response = await handleShopTerminalPaymentCancel(orderId, request, env);
      return withCors(response, request, env);
    }

    const shopTerminalPaymentMatch = path.match(/^\/api\/shop\/orders\/([^/]+)\/terminal-payment$/);
    if (shopTerminalPaymentMatch && request.method === 'GET') {
      const orderId = decodeURIComponent(shopTerminalPaymentMatch[1]);
      const response = await handleShopTerminalPaymentStatus(orderId, request, env);
      return withCors(response, request, env);
    }

    const shopOrderReceiptMatch = path.match(/^\/api\/shop\/orders\/([^/]+)\/receipt$/);
    if (shopOrderReceiptMatch && request.method === 'GET') {
      const orderId = decodeURIComponent(shopOrderReceiptMatch[1]);
      const response = await handleShopOrderReceipt(orderId, request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/submit' && request.method === 'POST') {
      const response = await handleSubmit(request, env, ctx);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/custom' && request.method === 'POST') {
      const response = await handleCustomListingSubmit(request, env, ctx);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/custom-image' && request.method === 'GET') {
      const response = await handleCustomImage(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/serial-decodes' && request.method === 'POST') {
      const response = await handleSerialDecodeEvent(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/decode' && request.method === 'POST') {
      const response = await handleDecodeRequest(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/decode/email' && request.method === 'POST') {
      const response = await handleDecodeEmailRequest(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/webhook' && request.method === 'POST') {
      const response = await handleWebhook(request, env, ctx);
      return withCors(response, request, env);
    }

    if (path === '/api/listings' && request.method === 'GET') {
      const response = await handleList(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/map' && request.method === 'GET') {
      const response = await handleMapListings(env);
      return withCors(response, request, env);
    }

    if (path === '/api/maps-config' && request.method === 'GET') {
      const response = await handleMapsConfig(env);
      return withCors(response, request, env);
    }

    if (path === '/api/image' && request.method === 'GET') {
      const response = await handleImageProxy(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/archive') && path.startsWith('/api/listings/') && request.method === 'POST') {
      const response = await handleArchiveListing(request, env, path);
      return withCors(response, request, env);
    }

    if (path.endsWith('/save') && path.startsWith('/api/listings/') && request.method === 'POST') {
      const response = await handleSaveListing(request, env, path);
      return withCors(response, request, env);
    }

    if (path.startsWith('/api/listings/') && path.endsWith('/debug') && request.method === 'GET') {
      const response = await handleGetListingDebug(request, env, path);
      return withCors(response, request, env);
    }

    if (path === '/api/listings/reprocess' && request.method === 'POST') {
      const response = await handleReprocessListing(request, env);
      return withCors(response, request, env);
    }

    if (path.startsWith('/api/listings/') && request.method === 'GET') {
      const response = await handleGetListing(request, env, path);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory' && request.method === 'GET') {
      const response = await handleInventoryList(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory' && request.method === 'POST') {
      const response = await handleInventoryCreate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory/summary' && request.method === 'GET') {
      const response = await handleInventorySummary(env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory/next-ccg-number' && request.method === 'GET') {
      const response = await handleInventoryNextCcgNumber(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/system/plaid-transactions' && request.method === 'GET') {
      const response = await handleDncBudgetSystemPlaidTransactions(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/system/sms-quota' && request.method === 'GET') {
      const response = await handleDncBudgetSystemSmsQuota(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/system/send-test-sms' && request.method === 'POST') {
      const response = await handleDncBudgetSystemSendTestSms(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/system/run-sync' && request.method === 'POST') {
      const response = await handleDncBudgetSystemRunSync(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/system/send-launch-announcement' && request.method === 'POST') {
      const response = await handleDncBudgetSendLaunchAnnouncement(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/public/analysis' && request.method === 'GET') {
      const response = await handleDncBudgetPublicAnalysis(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/months' && request.method === 'GET') {
      const response = await handleDncBudgetMonthsList(env);
      return withCors(response, request, env);
    }

    const dncBudgetTotalInMatch = path.match(/^\/api\/dncbudget\/months\/(\d{4}-\d{2})\/total-in$/);
    if (dncBudgetTotalInMatch && request.method === 'POST') {
      const response = await handleDncBudgetSetTotalIn(request, env, dncBudgetTotalInMatch[1]);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/transactions' && request.method === 'GET') {
      const month = new URL(request.url).searchParams.get('month');
      if (!month) {
        return withCors(jsonResponse({ ok: false, error: 'month query param is required' }, 400), request, env);
      }
      const response = await handleDncBudgetTransactionsList(env, month);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/transactions/log-charge' && request.method === 'POST') {
      const response = await handleDncBudgetLogCharge(request, env);
      return withCors(response, request, env);
    }

    const dncBudgetIgnoreMatch = path.match(/^\/api\/dncbudget\/transactions\/([^/]+)\/ignore$/);
    if (dncBudgetIgnoreMatch && request.method === 'POST') {
      const response = await handleDncBudgetTransactionIgnore(env, dncBudgetIgnoreMatch[1]);
      return withCors(response, request, env);
    }

    const dncBudgetMarkExpectedMatch = path.match(/^\/api\/dncbudget\/transactions\/([^/]+)\/mark-expected$/);
    if (dncBudgetMarkExpectedMatch && request.method === 'POST') {
      const response = await handleDncBudgetMarkExpected(request, env, dncBudgetMarkExpectedMatch[1]);
      return withCors(response, request, env);
    }

    const dncBudgetTxnPatchMatch = path.match(/^\/api\/dncbudget\/transactions\/([^/]+)$/);
    if (dncBudgetTxnPatchMatch && request.method === 'PATCH') {
      const response = await handleDncBudgetTransactionPatch(request, env, dncBudgetTxnPatchMatch[1]);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/categories' && request.method === 'GET') {
      const response = await handleDncBudgetCategoriesList(env);
      return withCors(response, request, env);
    }

    if (path === '/api/dncbudget/categories' && request.method === 'POST') {
      const response = await handleDncBudgetCategoryCreate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/summary' && request.method === 'GET') {
      const response = await handleAdminV2DashboardSummary(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/profit-trend' && request.method === 'GET') {
      const response = await handleAdminV2DashboardProfitTrend(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/inventory-aging' && request.method === 'GET') {
      const response = await handleAdminV2DashboardInventoryAging(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/inventory-by-category' && request.method === 'GET') {
      const response = await handleAdminV2DashboardInventoryByCategory(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/recent-sales' && request.method === 'GET') {
      const response = await handleAdminV2DashboardRecentSales(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/dashboard/oldest-inventory' && request.method === 'GET') {
      const response = await handleAdminV2DashboardOldestInventory(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-decodes' && request.method === 'GET') {
      const response = await handleAdminV2SerialDecodes(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-decodes/brand-responses' && request.method === 'GET') {
      const response = await handleAdminV2SerialDecodeBrandResponses(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-decodes/lookup-volume' && request.method === 'GET') {
      const response = await handleAdminV2SerialDecodeLookupVolume(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-decodes/daily-volume' && request.method === 'GET') {
      const response = await handleAdminV2SerialDecodeDailyVolume(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-decodes/dev-handoff' && request.method === 'GET') {
      const response = await handleAdminV2SerialDecodeDevHandoff(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-pattern-text' && request.method === 'GET') {
      const response = await handleAdminV2SerialPatternTextList(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-pattern-text' && request.method === 'POST') {
      const response = await handleAdminV2SerialPatternTextSave(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/search' && request.method === 'GET') {
      const response = await handleAdminV2Search(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/barcode-lookup' && request.method === 'GET') {
      const response = await handleAdminV2BarcodeLookup(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/upc-lookup' && request.method === 'GET') {
      const response = await handleAdminV2UpcLookup(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/serial-contexts/generate' && request.method === 'POST') {
      const response = await handleAdminV2SerialPatternContextGenerate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/activity-log' && request.method === 'GET') {
      const response = await handleAdminV2ActivityLog(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/shop-statistics' && request.method === 'GET') {
      const response = await handleAdminV2ShopStatistics(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/orders' && request.method === 'GET') {
      const response = await handleAdminV2Orders(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/orders/manual' && request.method === 'POST') {
      const response = await handleAdminV2ManualOrderCreate(request, env);
      return withCors(response, request, env);
    }

    const adminV2OrderShippingMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/shipping\/(quote|manual|buy|reverb|gx)$/);
    if (adminV2OrderShippingMatch && request.method === 'POST') {
      const orderId = decodeURIComponent(adminV2OrderShippingMatch[1]);
      const action = adminV2OrderShippingMatch[2];
      const response = action === 'quote'
        ? await handleAdminV2OrderShippingQuote(request, orderId, env)
        : action === 'buy'
          ? await handleAdminV2OrderShippingBuy(request, orderId, env)
          : action === 'reverb'
            ? await handleAdminV2OrderShippingReverbPush(request, orderId, env)
            : action === 'gx'
              ? await handleAdminV2OrderShippingGxPush(request, orderId, env)
              : await handleAdminV2OrderShippingManual(request, orderId, env);
      return withCors(response, request, env);
    }

    const adminV2OrderLabelMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/shipping\/label$/);
    if (adminV2OrderLabelMatch && request.method === 'GET') {
      const response = await handleAdminV2OrderShippingLabel(decodeURIComponent(adminV2OrderLabelMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2OrderInvoiceMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/shipping\/invoice$/);
    if (adminV2OrderInvoiceMatch && request.method === 'GET') {
      const response = await handleAdminV2OrderShippingInvoice(decodeURIComponent(adminV2OrderInvoiceMatch[1]), env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/shipping/templates' && request.method === 'GET') {
      const response = await handleAdminV2ShippingTemplates(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/shipping/templates' && request.method === 'POST') {
      const response = await handleAdminV2ShippingTemplateCreate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/easypost-config' && request.method === 'GET') {
      const response = await handleAdminV2EasyPostConfig(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/easypost-config' && request.method === 'POST') {
      const response = await handleAdminV2EasyPostConfigUpdate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/orders/picker' && request.method === 'GET') {
      const response = await handleAdminV2OrderPicker(request, env);
      return withCors(response, request, env);
    }

    const adminV2OrderAttachItemMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/items$/);
    if (adminV2OrderAttachItemMatch && request.method === 'POST') {
      const response = await handleAdminV2OrderAttachItem(request, decodeURIComponent(adminV2OrderAttachItemMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2InventoryItemOrderMatch = path.match(/^\/api\/admin-v2\/inventory\/(\d+)\/order$/);
    if (adminV2InventoryItemOrderMatch && request.method === 'GET') {
      const response = await handleAdminV2InventoryItemOrder(adminV2InventoryItemOrderMatch[1], env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/orders/reconcile-stripe-checkout' && request.method === 'POST') {
      const response = await handleAdminV2ReconcileStripeCheckoutOrders(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/mfr-orders' && request.method === 'GET') {
      const response = await handleAdminV2MfrOrders(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/mfr-orders' && request.method === 'POST') {
      const response = await handleAdminV2MfrOrderCreate(request, env);
      return withCors(response, request, env);
    }

    const adminV2MfrOrderFilesMatch = path.match(/^\/api\/admin-v2\/mfr-orders\/(\d+)\/files$/);
    if (adminV2MfrOrderFilesMatch && request.method === 'GET') {
      const response = await handleAdminV2MfrOrderFiles(Number(adminV2MfrOrderFilesMatch[1]), env);
      return withCors(response, request, env);
    }

    if (adminV2MfrOrderFilesMatch && request.method === 'POST') {
      const response = await handleAdminV2MfrOrderFileUpload(request, Number(adminV2MfrOrderFilesMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2MfrOrderFileMatch = path.match(/^\/api\/admin-v2\/mfr-orders\/files\/([^/]+)$/);
    if (adminV2MfrOrderFileMatch && request.method === 'GET') {
      const response = await handleAdminV2MfrOrderFileOpen(decodeURIComponent(adminV2MfrOrderFileMatch[1]), env);
      return withCors(response, request, env);
    }

    if (adminV2MfrOrderFileMatch && request.method === 'DELETE') {
      const response = await handleAdminV2MfrOrderFileDelete(decodeURIComponent(adminV2MfrOrderFileMatch[1]), env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/payment-links' && request.method === 'GET') {
      const response = await handleAdminV2PaymentLinks(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/stripe-config' && request.method === 'GET') {
      const response = await handleAdminV2StripeConfig(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/stripe-config' && request.method === 'POST') {
      const response = await handleAdminV2StripeConfigUpdate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/vacation-mode' && request.method === 'GET') {
      const response = await handleAdminV2VacationModeConfig(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/vacation-mode' && request.method === 'POST') {
      const response = await handleAdminV2VacationModeConfigUpdate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/v2-decode-config' && request.method === 'GET') {
      const response = await handleAdminV2V2DecodeConfig(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/v2-decode-config' && request.method === 'POST') {
      const response = await handleAdminV2V2DecodeConfigUpdate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/system-settings' && request.method === 'GET') {
      const response = await handleAdminV2SystemSettings(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/system-settings' && request.method === 'POST') {
      const response = await handleAdminV2SystemSettingsUpdate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/order-confirmation-email/test' && request.method === 'POST') {
      const response = await handleAdminV2OrderConfirmationEmailTest(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/marketing/subscribe' && request.method === 'POST') {
      const response = await handleAdminV2BrevoMarketingSubscribe(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/payment-links/marked-items' && request.method === 'GET') {
      const response = await handleAdminV2PaymentLinkMarkedItems(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/payment-links' && request.method === 'POST') {
      const response = await handleAdminV2PaymentLinkCreate(request, env);
      return withCors(response, request, env);
    }

    const adminV2PaymentLinkDeactivateMatch = path.match(/^\/api\/admin-v2\/payment-links\/([^/]+)\/deactivate$/);
    if (adminV2PaymentLinkDeactivateMatch && request.method === 'POST') {
      const response = await handleAdminV2PaymentLinkDeactivate(decodeURIComponent(adminV2PaymentLinkDeactivateMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2OrderMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)$/);
    if (adminV2OrderMatch && request.method === 'GET') {
      const response = await handleAdminV2OrderDetail(decodeURIComponent(adminV2OrderMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2OrderStatusFlagsMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/status-flags$/);
    if (adminV2OrderStatusFlagsMatch && request.method === 'POST') {
      const response = await handleAdminV2OrderStatusFlagsUpdate(
        request,
        decodeURIComponent(adminV2OrderStatusFlagsMatch[1]),
        env,
      );
      return withCors(response, request, env);
    }

    const adminV2OrderAccountFundsMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/account-funds$/);
    if (adminV2OrderAccountFundsMatch && request.method === 'POST') {
      const response = await handleAdminV2OrderAccountFunds(
        request,
        decodeURIComponent(adminV2OrderAccountFundsMatch[1]),
        env,
      );
      return withCors(response, request, env);
    }

    const adminV2OrderRefundMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/refund$/);
    if (adminV2OrderRefundMatch && request.method === 'POST') {
      const response = await handleAdminV2OrderRefund(decodeURIComponent(adminV2OrderRefundMatch[1]), env);
      return withCors(response, request, env);
    }

    const adminV2OrderRollbackMatch = path.match(/^\/api\/admin-v2\/orders\/([^/]+)\/rollback$/);
    if (adminV2OrderRollbackMatch && request.method === 'POST') {
      const response = await handleAdminV2OrderRollback(decodeURIComponent(adminV2OrderRollbackMatch[1]), env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/value-reports' && request.method === 'GET') {
      const response = await handleAdminV2ValueReports(request, env);
      return withCors(response, request, env);
    }

    const adminV2ValueReportItemMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)$/);
    if (adminV2ValueReportItemMatch && request.method === 'GET') {
      const response = await handleAdminV2ValueReportItem(adminV2ValueReportItemMatch[1], env);
      return withCors(response, request, env);
    }

    const adminV2ValueReportFulfilledMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/fulfilled$/);
    if (adminV2ValueReportFulfilledMatch && request.method === 'POST') {
      const response = await handleAdminV2ValueReportFulfilledUpdate(adminV2ValueReportFulfilledMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2ValueReportDeleteMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/delete$/);
    if (adminV2ValueReportDeleteMatch && request.method === 'POST') {
      const response = await handleAdminV2ValueReportDelete(adminV2ValueReportDeleteMatch[1], env);
      return withCors(response, request, env);
    }

    const adminV2ValueReportGenerateMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/generate-report$/);
    if (adminV2ValueReportGenerateMatch && request.method === 'POST') {
      const response = await handleAdminV2GenerateReport(adminV2ValueReportGenerateMatch[1], env, ctx);
      return withCors(response, request, env);
    }

    const adminV2ValueReportSendAltEmailMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/send-alt-email$/);
    if (adminV2ValueReportSendAltEmailMatch && request.method === 'POST') {
      const response = await handleAdminV2ValueReportSendAltEmail(adminV2ValueReportSendAltEmailMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2ValueReportGeneratePdfMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/generate-pdf$/);
    if (adminV2ValueReportGeneratePdfMatch && request.method === 'POST') {
      const response = await handleAdminV2ValueReportGeneratePdf(adminV2ValueReportGeneratePdfMatch[1], env);
      return withCors(response, request, env);
    }

    const adminV2AuthDraftMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/authenticity-draft$/);
    if (adminV2AuthDraftMatch && request.method === 'POST') {
      const response = await handleAdminV2AuthenticityDraftSave(adminV2AuthDraftMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2AuthPreviewMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/authenticity-preview$/);
    if (adminV2AuthPreviewMatch && request.method === 'POST') {
      const response = await handleAdminV2AuthenticityPreview(adminV2AuthPreviewMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2AuthSendMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/authenticity-send$/);
    if (adminV2AuthSendMatch && request.method === 'POST') {
      const response = await handleAdminV2AuthenticitySend(adminV2AuthSendMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2AuthAiPolishMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/authenticity-ai-polish$/);
    if (adminV2AuthAiPolishMatch && request.method === 'POST') {
      const response = await handleAdminV2AuthenticityAiPolish(adminV2AuthAiPolishMatch[1], request, env);
      return withCors(response, request, env);
    }

    const adminV2AuthParseChecklistMatch = path.match(/^\/api\/admin-v2\/value-reports\/(\d+)\/authenticity-parse-checklist$/);
    if (adminV2AuthParseChecklistMatch && request.method === 'POST') {
      const response = await handleAdminV2AuthenticityParseChecklist(adminV2AuthParseChecklistMatch[1], request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/evaluated') && path.startsWith('/api/admin-v2/serial-decodes/') && request.method === 'POST') {
      const response = await handleAdminV2SerialDecodeEvaluatedUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/run-analysis') && path.startsWith('/api/admin-v2/serial-decodes/') && request.method === 'POST') {
      const response = await handleAdminV2SerialDecodeRunAnalysis(path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/delete') && path.startsWith('/api/admin-v2/serial-decodes/') && request.method === 'POST') {
      const response = await handleAdminV2SerialDecodeDelete(path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/delete') && path.startsWith('/api/admin-v2/shop-statistics/') && request.method === 'POST') {
      const response = await handleAdminV2ShopStatisticDelete(path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/labels.pdf' && request.method === 'GET') {
      const response = await handleAdminV2InventoryLabelsPdf(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/labels.pdf' && request.method === 'POST') {
      const response = await handleAdminV2InventoryLabelsPdfPost(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/categories' && request.method === 'GET') {
      const response = await handleAdminV2InventoryCategories(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/categories' && request.method === 'POST') {
      const response = await handleAdminV2InventoryCategoryCreate(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/update') && path.startsWith('/api/admin-v2/inventory/categories/') && request.method === 'POST') {
      const response = await handleAdminV2InventoryCategoryUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/delete') && path.startsWith('/api/admin-v2/inventory/categories/') && request.method === 'POST') {
      const response = await handleAdminV2InventoryCategoryDelete(path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/purchased-lots' && request.method === 'GET') {
      const response = await handleAdminV2PurchaseLots(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/purchased-lots' && request.method === 'POST') {
      const response = await handleAdminV2PurchaseLotCreate(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/update') && path.startsWith('/api/admin-v2/purchased-lots/') && request.method === 'POST') {
      const response = await handleAdminV2PurchaseLotUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/items') && path.startsWith('/api/admin-v2/purchased-lots/') && request.method === 'GET') {
      const response = await handleAdminV2PurchaseLotItems(path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/subscriptions' && request.method === 'GET') {
      const response = await handleAdminV2InventorySubscriptions(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/custom-template' && request.method === 'GET') {
      const response = await handleAdminV2InventoryCustomTemplate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/reframe' && request.method === 'POST') {
      const response = await handleAdminV2InventoryReframe(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/photo-analysis' && request.method === 'POST') {
      const response = await handleAdminV2InventoryPhotoAnalysis(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/unmark-all' && request.method === 'POST') {
      const response = await handleAdminV2InventoryUnmarkAll(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/merge-marked' && request.method === 'POST') {
      const response = await handleAdminV2InventoryMergeMarked(env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/reverb/sync-sold-dry-run' && request.method === 'GET') {
      const response = await handleReverbSyncSoldDryRun(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/reverb/order-debug' && request.method === 'GET') {
      const response = await handleReverbOrderDebug(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/reverb/sync-sold' && request.method === 'POST') {
      const response = await handleReverbSyncSoldCommit(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/backfill-barcodes' && request.method === 'POST') {
      const response = await handleAdminV2InventoryBackfillBarcodes(env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/mark') && path.startsWith('/api/admin-v2/inventory/') && request.method === 'POST') {
      const response = await handleAdminV2InventoryMarkUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/inventory/eval-next' && request.method === 'GET') {
      const response = await handleAdminV2InventoryEvalNext(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/clear-tag-reprint') && path.startsWith('/api/admin-v2/inventory/') && request.method === 'POST') {
      const response = await handleAdminV2InventoryClearTagReprint(path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/maintenance/inventory-image-orphans' && request.method === 'POST') {
      const response = await handleInventoryImageOrphans(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/listings/purge-old' && request.method === 'POST') {
      const response = await handlePurgeOldListings(env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/ai-analysis') && path.startsWith('/api/admin-v2/listings/') && request.method === 'POST') {
      const response = await handleAdminV2ListingAiAnalysisSave(request, env, path);
      return withCors(response, request, env);
    }

    if (path.startsWith('/api/admin-v2/listings/') && request.method === 'GET') {
      const response = await handleAdminV2GetListing(env, path);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory/package-create' && request.method === 'POST') {
      const response = await handleInventoryPackageCreate(env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory-image' && (request.method === 'GET' || request.method === 'HEAD')) {
      const response = await handleInventoryImage(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/listing-image' && request.method === 'GET') {
      const response = await handleListingImage(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory/upload-image' && request.method === 'POST') {
      const response = await handleInventoryImageUpload(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/inventory/import-image' && request.method === 'POST') {
      const response = await handleInventoryImageImport(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/update') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/delete') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryDelete(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-preview') && path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryReverbPreview(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/gx-preview') && path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryGxPreview(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/gx-add') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryGxAdd(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/gx-publish') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryGxPublish(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/gx-status') && path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryGxStatus(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/gx-remove') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryGxRemove(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-shipping') && path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryReverbShippingGet(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-shipping') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryReverbShippingUpdate(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-add') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryReverbAdd(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-remove') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryReverbRemove(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-force-clear') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryReverbForceClear(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-add') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbAdd(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-remove') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbRemove(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-mark-sold') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbMarkSold(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-groups') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbGroups(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-exclude') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbExclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/fb-include') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryFbInclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/fb-ignore-list' && request.method === 'GET') {
      const response = await handleFbIgnoreListGet(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/fb-ignore-list' && request.method === 'POST') {
      const response = await handleFbIgnoreListPost(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/cl-link') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryClLink(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/cl-remove') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryClRemove(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/cl-mark-sold') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryClMarkSold(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/cl-exclude') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryClExclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/cl-include') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryClInclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/cl-ignore-list' && request.method === 'GET') {
      const response = await handleClIgnoreListGet(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/cl-ignore-list' && request.method === 'POST') {
      const response = await handleClIgnoreListPost(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/offerup-link') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryOfferUpLink(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/offerup-remove') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryOfferUpRemove(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/offerup-mark-sold') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryOfferUpMarkSold(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/offerup-exclude') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryOfferUpExclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/offerup-include') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryOfferUpInclude(request, path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/offerup-ignore-list' && request.method === 'GET') {
      const response = await handleOfferUpIgnoreListGet(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/offerup-ignore-list' && request.method === 'POST') {
      const response = await handleOfferUpIgnoreListPost(request, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-debug') && path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryReverbDebug(request, path, env);
      return withCors(response, request, env);
    }

    if (path.endsWith('/reverb-shipping-check') && path.startsWith('/api/inventory/') && request.method === 'POST') {
      const response = await handleInventoryReverbShippingCheck(request, path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/reverb/shipping-profiles' && request.method === 'GET') {
      const response = await handleReverbShippingProfiles(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/probe' && request.method === 'GET') {
      const response = await handleAdminV2GxProbe(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/channel-category-audit' && request.method === 'GET') {
      const response = await handleAdminV2ChannelCategoryAudit(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/status' && request.method === 'GET') {
      const response = await handleAdminV2GxStatus(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/raw' && request.method === 'POST') {
      const response = await handleAdminV2GxRaw(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/reference' && request.method === 'GET') {
      const response = await handleAdminV2GxReference(request, env);
      return withCors(response, request, env);
    }

    // eBay: Connect (OAuth), status + settings (System Settings > eBay).
    if (path === '/api/admin-v2/ebay/connect' && request.method === 'GET') {
      return handleEbayConnect(env);
    }
    if (path === EBAY_OAUTH_CALLBACK_PATH && request.method === 'GET') {
      return handleEbayOAuthCallback(request, env);
    }
    if (path === '/api/admin-v2/ebay/disconnect' && request.method === 'POST') {
      return withCors(await handleEbayDisconnect(env), request, env);
    }
    if (path === '/api/admin-v2/ebay/status' && request.method === 'GET') {
      return withCors(await handleEbayStatus(env), request, env);
    }
    if (path === '/api/admin-v2/ebay/settings' && request.method === 'POST') {
      return withCors(await handleEbaySettingsSave(request, env), request, env);
    }
    if (path === '/api/admin-v2/ebay/location' && request.method === 'POST') {
      return withCors(await handleEbayCreateLocation(request, env), request, env);
    }
    if (path === '/api/admin-v2/ebay/taxonomy' && request.method === 'GET') {
      return withCors(await handleEbayTaxonomy(request, env), request, env);
    }
    if (path === '/api/admin-v2/ebay/sync-sold' && request.method === 'POST') {
      return withCors(await handleEbaySyncSold(env), request, env);
    }
    if (path.startsWith('/api/inventory/') && path.endsWith('/ebay-prepare') && request.method === 'GET') {
      return withCors(await handleEbayPrepare(request, path, env), request, env);
    }
    if (path.startsWith('/api/inventory/') && path.endsWith('/ebay-add') && request.method === 'POST') {
      return withCors(await handleEbayAdd(request, path, env), request, env);
    }
    if (path.startsWith('/api/inventory/') && path.endsWith('/ebay-remove') && request.method === 'POST') {
      return withCors(await handleEbayRemove(request, path, env), request, env);
    }

    if (path === '/api/admin-v2/gx/webhook-config' && request.method === 'POST') {
      const response = await handleAdminV2GxWebhookConfig(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/webhook-events' && request.method === 'GET') {
      const response = await handleAdminV2GxWebhookEvents(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/gx/sync-sold' && request.method === 'POST') {
      const response = await handleAdminV2GxSyncSold(request, env);
      return withCors(response, request, env);
    }

    if (path.startsWith('/api/inventory/') && request.method === 'GET') {
      const response = await handleInventoryGet(path, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/advertising-flyers' && request.method === 'GET') {
      const response = await handleAdminV2AdvertisingFlyersList(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/advertising-flyers' && request.method === 'POST') {
      const response = await handleAdminV2AdvertisingFlyersCreate(request, env);
      return withCors(response, request, env);
    }

    if (path === '/api/admin-v2/advertising-flyers/lookup' && request.method === 'POST') {
      const response = await handleAdminV2AdvertisingFlyersLookup(request, env);
      return withCors(response, request, env);
    }

    const advertisingFlyerItemMatch = path.match(/^\/api\/admin-v2\/advertising-flyers\/(\d+)$/);
    if (advertisingFlyerItemMatch && request.method === 'PATCH') {
      const response = await handleAdminV2AdvertisingFlyersUpdate(path, request, env);
      return withCors(response, request, env);
    }
    if (advertisingFlyerItemMatch && request.method === 'DELETE') {
      const response = await handleAdminV2AdvertisingFlyersDelete(path, env);
      return withCors(response, request, env);
    }

    return withCors(new Response('Not found', { status: 404 }), request, env);
  },
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    return;
  },
  async queue(batch: MessageBatch<{ evaluationId: number }>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      await runGuitarEvalReportGeneration(message.body.evaluationId, env);
      message.ack();
    }
  },
};
