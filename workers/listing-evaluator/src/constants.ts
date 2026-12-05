// Use each page's final URL (what Cloudflare Pages serves without a redirect): Pages drops
// ".html" and adds a trailing slash for folder pages. Sitemap entries that redirect are errors.
export const SITEMAP_STATIC_URLS = [
  { loc: '/', changefreq: 'weekly', priority: '1.0' },
  { loc: '/decoders/guitar-serial-decoder-lookup/', changefreq: 'monthly', priority: '0.9' },
  { loc: '/decoders/gibson-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/kramer-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/bc-rich-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/fender-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/squier-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/epiphone-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/taylor-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/martin-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/ibanez-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/yamaha-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/prs-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/esp-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/schecter-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/gretsch-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/jackson-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/cort-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/takamine-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/washburn-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/dean-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/ernieball-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/guild-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/alvarez-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/godin-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/ovation-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/charvel-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/decoders/rickenbacker-guitar-serial-number-decoder/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/guitars-and-gear-for-sale/', changefreq: 'daily', priority: '0.9' },
  { loc: '/faq/', changefreq: 'monthly', priority: '0.6' },
  { loc: '/guitar-repair-services-pricing/', changefreq: 'monthly', priority: '0.7' },
  { loc: '/about-us', changefreq: 'monthly', priority: '0.6' },
  { loc: '/guitar-value-report-evaluation/', changefreq: 'monthly', priority: '0.7' },
  { loc: '/guitar-authenticity-report/', changefreq: 'monthly', priority: '0.7' },
  { loc: '/we-buy-music-gear-denver-englewood/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/denver-area-music-gear-consignment/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/musical-gear-financing/', changefreq: 'monthly', priority: '0.8' },
  { loc: '/gibson-guitar-serial-number-history', changefreq: 'monthly', priority: '0.7' },
  { loc: '/ccg-englewood-broadway-gothic-theatre-history', changefreq: 'monthly', priority: '0.6' },
  { loc: '/contact-us', changefreq: 'monthly', priority: '0.6' },
  { loc: '/privacy-policy', changefreq: 'monthly', priority: '0.3' },
  { loc: '/terms-conditions', changefreq: 'monthly', priority: '0.3' },
  { loc: '/fender-telecaster-2026-contest/', changefreq: 'daily', priority: '0.8' },
];
export const SHOP_BASE_PATH = '/guitars-and-gear-for-sale';
// Store code of the Englewood shop's Google Business Profile; the local inventory
// feed's g:store_code must match it for free local listings.
export const GOOGLE_BUSINESS_PROFILE_STORE_CODE = '14180743502339761067';
export const SHOP_STATIC_ORIGIN = 'https://ccg-2k1.pages.dev';
export const DEFAULT_SALE_DESCRIPTION_POSTFIX = `📍 Local pickup in Englewood, CO

🔐 Come to our shop in Englewood during business hours and give this item (and many others) a try 🔐
Thu: 10am-4pm
Fri: 10am-4pm
Sat: 10am-4pm
Sun: 10am-4pm
Mon: Closed
Tue: Closed
Wed: Closed
** We can still make arrangements for you to see this item outside of business hours.  Just send us a message!

⸻

💳 Payment options:
• Online checkout: credit/debit card and standard Stripe payment methods
• In-store checkout: cash, Venmo, Zelle, CashApp, PayPal, credit/debit card, or financing on eligible larger purchases
• Financing is available in-store only through Affirm or Klarna via Stripe, subject to approval

⸻

Message us with any questions!
info@coalcreekguitars.com
(303) 376-9214 (call or text anytime)

⸻

About Coal Creek Guitars:

Coal Creek Guitars has been serving the Denver area since 2017, specializing in clean, affordable, ready-to-play instruments.

Every guitar we offer is:
• Cleaned, checked, and properly set up
• Ready to play from day one
• Carefully selected to provide real value

We focus on helping people get started the right way — without overpaying or dealing with unknown online sellers.`;
export const ASSOCIATE_COOKIE_NAME = 'ccg_associate';
export const ASSOCIATE_COOKIE_VALUE = 'associate';
export const SHOP_SALES_TAX_RATE = 0.0805;
// Root inventory categories treated as "big" for combined shipping purposes:
// when a cart has any item in these categories, only those items' shipping
// costs are charged (smaller items ride along free). When a cart has none of
// these, each shippable item's cost is summed individually instead.
export const SHOP_BIG_SHIPPING_CATEGORIES = new Set(['Guitar', 'Bass', 'Stringed Instruments', 'Amplification']);
export const CCG_YOUTUBE_CHANNEL_ID = 'UCV-kDQjH_cWcsxwg0GZKX3g';
export const DEFAULT_CO_SALES_TAX_RATE_ID = 'txr_1TSEdADCplz62P7p4H6E7YJK';
export const ALLOWED_MFR_CODES = new Set(['DUNLOP', 'NOMAD', "D'ADDARIO"]);
export const SHOP_COUPONS = new Map<string, { amountOffCents: number }>([
  ['TAKE100', { amountOffCents: 10000 }],
]);

export const MAX_URLS = 20;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;
export const CUSTOM_MAX_PHOTOS = 10;
export const CUSTOM_MAX_TEXT_LENGTH = 5000;
export const REVERB_API_BASE_URL = 'https://api.reverb.com/api';
export const REVERB_SEARCH_API_URL = 'https://api.reverb.com/api/listings';
export const REVERB_PRICING_SEARCH_LIMIT = 12;
export const GX_API_BASE_URL = 'https://www.sweetwater.com/used/public-api/v1';
export const CCG_NUMBER_MIN = 100000;
export const CCG_NUMBER_MAX = 999999;
export const CCG_NUMBER_ATTEMPTS = 25;
export const INVENTORY_MAX_IMAGES = 20;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const SERIAL_DECODE_HOURLY_LIMIT = 60;
export const SERIAL_DECODE_DUPLICATE_WINDOW_HOURS = 24;
export const SERIAL_AI_HOURLY_LIMIT = 20;
export const ACTIVITY_BASE_URL = 'https://www.coalcreekguitars.com';

export type ActivityEventKey =
  | 'decode_success'
  | 'decode_failure'
  | 'listing_eval_completed'
  | 'inventory_marked_sold'
  | 'inventory_updated'
  | 'inventory_added'
  | 'failed_serial_evaluated';

export const ACTIVITY_EVENT_TYPE_SEEDS: Array<{ key: ActivityEventKey; templateText: string; iconKey: string }> = [
  { key: 'decode_success', templateText: 'User decoded serial #{{serial}} in the {{brand}} decoder', iconKey: 'check-circle' },
  { key: 'decode_failure', templateText: 'User attempted to decode serial #{{serial}} in {{brand}} decoder', iconKey: 'x-circle' },
  { key: 'listing_eval_completed', templateText: 'Listing Eval completed for {{title}}', iconKey: 'sale' },
  { key: 'inventory_marked_sold', templateText: 'Inventory item {{title}} marked sold', iconKey: 'inventory' },
  { key: 'inventory_updated', templateText: 'Inventory item {{title}} updated', iconKey: 'inventory' },
  { key: 'inventory_added', templateText: 'Inventory item {{title}} added to system.', iconKey: 'inventory' },
  { key: 'failed_serial_evaluated', templateText: 'Failed {{brand}} Serial Number {{serial}} evaluated by an admin.', iconKey: 'check-circle' },
];

export const BRAND_ACTIVITY_META: Record<string, { label: string; decoderSlug: string; logoFile: string }> = {
  gibson: { label: 'Gibson', decoderSlug: 'gibson', logoFile: 'Gibson-logo.png' },
  epiphone: { label: 'Epiphone', decoderSlug: 'epiphone', logoFile: 'Epiphone-Logo.png' },
  fender: { label: 'Fender', decoderSlug: 'fender', logoFile: 'Fender-logo.jpg' },
  taylor: { label: 'Taylor', decoderSlug: 'taylor', logoFile: 'Taylor_guitar_logo.png' },
  martin: { label: 'Martin', decoderSlug: 'martin', logoFile: 'Martin_guitar_logo.png' },
  ibanez: { label: 'Ibanez', decoderSlug: 'ibanez', logoFile: 'Ibanez_guitars_logo.webp' },
  yamaha: { label: 'Yamaha', decoderSlug: 'yamaha', logoFile: 'yamaha-logo.jpg' },
  prs: { label: 'PRS', decoderSlug: 'prs', logoFile: 'Prs_guitars_logo.png' },
  esp: { label: 'ESP', decoderSlug: 'esp', logoFile: 'esp-logo.png' },
  schecter: { label: 'Schecter', decoderSlug: 'schecter', logoFile: 'Schecter_Guitar_Research_logo.svg' },
  gretsch: { label: 'Gretsch', decoderSlug: 'gretsch', logoFile: 'gretsch-guitars-logo.png' },
  jackson: { label: 'Jackson', decoderSlug: 'jackson', logoFile: 'Jackson_guitars_logo.png' },
  squier: { label: 'Squier', decoderSlug: 'squier', logoFile: 'Squier_guitars_logo.png' },
  cort: { label: 'Cort', decoderSlug: 'cort', logoFile: 'Cort_Logo.png' },
  takamine: { label: 'Takamine', decoderSlug: 'takamine', logoFile: 'Takamine_guitar_logo.png' },
  washburn: { label: 'Washburn', decoderSlug: 'washburn', logoFile: 'Washburn_Guitars_logo.png' },
  dean: { label: 'Dean', decoderSlug: 'dean', logoFile: 'Dean_Guitars_logo.png' },
  ernieball: { label: 'Ernie Ball Music Man', decoderSlug: 'ernieball', logoFile: 'Ernie_ball_music_man_logo.png' },
  ernieballmusicman: { label: 'Ernie Ball Music Man', decoderSlug: 'ernieball', logoFile: 'Ernie_ball_music_man_logo.png' },
  musicman: { label: 'Ernie Ball Music Man', decoderSlug: 'ernieball', logoFile: 'Ernie_ball_music_man_logo.png' },
  guild: { label: 'Guild', decoderSlug: 'guild', logoFile: 'Guild-logo.png' },
  alvarez: { label: 'Alvarez', decoderSlug: 'alvarez', logoFile: 'alvarez.png' },
  godin: { label: 'Godin', decoderSlug: 'godin', logoFile: 'Godin_guitars_logo.png' },
  ovation: { label: 'Ovation', decoderSlug: 'ovation', logoFile: 'Ovation_Logo.png' },
  charvel: { label: 'Charvel', decoderSlug: 'charvel', logoFile: 'Charvel-Logo.jpg' },
  rickenbacker: { label: 'Rickenbacker', decoderSlug: 'rickenbacker', logoFile: 'Rickenbacker-logo.png' },
  kramer: { label: 'Kramer', decoderSlug: 'kramer', logoFile: 'Kramer_guitars_logo.png' },
  bcrich: { label: 'B.C. Rich', decoderSlug: 'bc-rich', logoFile: 'bc-rich.jpg' },
};

export const SUPPORTED_ORIGINS = [
  'https://www.coalcreekguitars.com',
];

export const CATEGORY_OPTIONS = [
  'Accessories',
  'Acoustic Bass',
  'Acoustic Guitars',
  'Amps',
  'Band and Orchestra',
  'Bass Guitars',
  'Cases & Bags',
  'DJ and Lighting Gear',
  'Drums and Percussion',
  'Effects and Pedals',
  'Electric Guitars',
  'Folk Instruments',
  'Home Audio',
  'Keyboards and Synths',
  'Other',
  'Packages',
  'Parts',
  'Pro Audio',
];

export const CONDITION_OPTIONS = [
  'Mint',
  'Excellent',
  'Very Good',
  'Good',
  'Fair',
  'Poor',
  'Non Functioning',
];

export const SINGLE_FIELD_KEYS = [
  'category',
  'brand',
  'model',
  'finish',
  'year',
  'serial',
  'serial_brand',
  'serial_year',
  'serial_model',
  'value_private_party_low',
  'value_private_party_low_notes',
  'value_private_party_medium',
  'value_private_party_medium_notes',
  'value_private_party_high',
  'value_private_party_high_notes',
  'pricing_source',
  'pricing_confidence',
  'pricing_comp_count',
  'pricing_notes',
  'value_pawn_shop_notes',
  'value_online_notes',
  'known_weak_points',
  'typical_repair_needs',
  'buyers_worry',
  'og_specs_pickups',
  'og_specs_tuners',
  'og_specs_common_mods',
  'buyer_what_to_check',
  'buyer_common_misrepresent',
  'seller_how_to_price_realistic',
  'seller_fixes_add_value_or_waste',
  'seller_as_is_notes',
];

export const DEFAULT_TEXT = {
  known_weak_points: 'Potential issues with electronics or hardware over time.',
  typical_repair_needs: 'Possible need for setup adjustments or electronics cleaning.',
  buyers_worry: 'Check for neck straightness and electronics functionality.',
  og_specs_common_mods: 'Common mods vary; verify originality and parts.',
  buyer_what_to_check: 'Inspect electronics, neck relief, fret wear, and hardware function.',
  buyer_common_misrepresent: 'Watch for misrepresented year, model, or replaced parts.',
  seller_how_to_price_realistic: 'Price realistically by comparing recent sales in similar condition.',
  seller_fixes_add_value_or_waste: 'Minor setup and cleaning can help; major repairs may not pay off.',
  seller_as_is_notes: 'Sell as-is if repair costs exceed value gains.',
};

// Manual orders went live on this date; items sold before it are never expected to have
// an order (the Inventory Manager "Sold, no order" filter only looks from here forward).
export const MANUAL_ORDERS_START_DATE = '2026-10-23';
