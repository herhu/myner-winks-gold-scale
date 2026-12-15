export type WeightTier = 'light' | 'moderate' | 'hefty';

export type SentimentTagId =
  | 'daily-staple'
  | 'overpriced'
  | 'packaging-annoyance'
  | 'would-switch'
  | 'surprise-favorite';

export interface SentimentTag {
  id: SentimentTagId;
  label: string;
  polarity: 'positive' | 'critical';
  winksReaction: string;
  brandSignal: string;
  scaleVibe: string;
}

export interface HomeProduct {
  id: string;
  name: string;
  brand: string;
  sizeLabel: string;
  barcode: string;
  tier: WeightTier;
  accentColor: string;
  secondaryColor: string;
  badgeIcon: 'coffee' | 'seltzer' | 'soap' | 'granola' | 'custom';
  winksClue: string;
  missKissPrompt: string;
  /** Optional captured photo data URL when scanned with the live camera. */
  photoDataUrl?: string;
  /** Optional receipt/purchase metadata extracted via OCR. */
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
}

export const SENTIMENT_TAGS: readonly SentimentTag[] = [
  {
    id: 'daily-staple',
    label: 'Daily staple',
    polarity: 'positive',
    winksReaction: 'A true pantry staple! Reliable goods deserve a fair weighing.',
    brandSignal: 'High retention · habitual repurchase',
    scaleVibe: 'Steady Assay · Brands track repeat loyalty',
  },
  {
    id: 'overpriced',
    label: 'Feels overpriced',
    polarity: 'critical',
    winksReaction: 'Overpriced, eh? Brands pay top gold for straight talk — step right up!',
    brandSignal: 'Price elasticity alert · high-value critique',
    scaleVibe: 'High-value price signal · Full Assay Weight!',
  },
  {
    id: 'packaging-annoyance',
    label: 'Annoying packaging',
    polarity: 'critical',
    winksReaction: 'Fussy packaging! Honest flaws are pure gold to the makers. Weigh away!',
    brandSignal: 'UX/packaging friction · actionable CPG signal',
    scaleVibe: 'Packaging defect signal · Full Assay Weight!',
  },
  {
    id: 'would-switch',
    label: 'Might switch brands',
    polarity: 'critical',
    winksReaction: 'Eyeing a rival brand? That candor earns full assay weight in my shop!',
    brandSignal: 'Churn risk insight · premium brand value',
    scaleVibe: 'Churn alert insight · Full Assay Weight!',
  },
  {
    id: 'surprise-favorite',
    label: 'Better than expected',
    polarity: 'positive',
    winksReaction: 'A pleasant surprise in the cupboard! Let’s see what gold it holds.',
    brandSignal: 'Positive disconfirmation · advocacy potential',
    scaleVibe: 'Delight signal · Full Assay Weight!',
  },
] as const;

export const HOME_PRODUCTS: readonly HomeProduct[] = [
  {
    id: 'roast-coffee',
    name: 'Roast & Co. Whole Beans',
    brand: 'Roast & Co.',
    sizeLabel: '500g bag',
    barcode: '8 41209 30411 7',
    tier: 'hefty',
    accentColor: '#7C3F1D',
    secondaryColor: '#D89B3C',
    badgeIcon: 'coffee',
    winksClue: 'Feels hefty… might hold several bars before the brass complains.',
    missKissPrompt: 'How’s that morning brew holding up in your kitchen?',
  },
  {
    id: 'berry-seltzer',
    name: 'Berry Fizz Seltzer',
    brand: 'Meadow Spring',
    sizeLabel: '1L bottle',
    barcode: '5 06044 19822 4',
    tier: 'moderate',
    accentColor: '#2E6F5E',
    secondaryColor: '#E9C46A',
    badgeIcon: 'seltzer',
    winksClue: 'Solid household staple — steady heft, don’t push it past its manners.',
    missKissPrompt: 'How’s the fizz and flavor holding up in your fridge?',
  },
  {
    id: 'citrus-soap',
    name: 'Citrus Spark Dish Soap',
    brand: 'BrightSink',
    sizeLabel: '750ml bottle',
    barcode: '7 29110 88201 2',
    tier: 'moderate',
    accentColor: '#D97706',
    secondaryColor: '#FCD34D',
    badgeIcon: 'soap',
    winksClue: 'Fair weight on the pan — watch how the beam sways after drop two!',
    missKissPrompt: 'Doing the job at your sink, or leaving suds to be desired?',
  },
  {
    id: 'crunch-granola',
    name: 'Cinnamon Crunch Granola',
    brand: 'Hearth & Hive',
    sizeLabel: '350g box',
    barcode: '4 00918 55210 9',
    tier: 'light',
    accentColor: '#B45309',
    secondaryColor: '#FDE68A',
    badgeIcon: 'granola',
    winksClue: 'Lighter box than it looks — tread carefully with heavy bullion!',
    missKissPrompt: 'Worth another spot in your pantry, or mostly crumbs?',
  },
] as const;

export function getProductById(id: string): HomeProduct {
  return HOME_PRODUCTS.find((p) => p.id === id) ?? HOME_PRODUCTS[0];
}

export function createCustomScannedProduct(params: {
  name: string;
  brand?: string;
  sizeLabel?: string;
  barcode?: string;
  tier?: WeightTier;
  photoDataUrl?: string;
  storeName?: string;
  unitPrice?: string;
  totalPrice?: string;
}): HomeProduct {
  const tier = params.tier ?? 'moderate';
  const winksClue =
    tier === 'hefty'
      ? 'Feels hefty… might hold several bars before the brass complains.'
      : tier === 'light'
        ? 'Lighter item than it looks — tread carefully with heavy bullion!'
        : 'Solid household item — steady heft, watch the beam tilt after drop two!';

  return {
    id: `custom-${params.barcode || Date.now()}`,
    name: params.name.trim() || 'My Home Product',
    brand: params.brand?.trim() || params.storeName?.trim() || 'Scanned at Home',
    sizeLabel: params.sizeLabel?.trim() || 'Real scan',
    barcode: params.barcode || 'LIVE PHOTO',
    tier,
    accentColor: '#6E3416',
    secondaryColor: '#EAB325',
    badgeIcon: 'custom',
    winksClue,
    missKissPrompt: 'Fresh off your camera! Give me your honest 2-tap take on it.',
    photoDataUrl: params.photoDataUrl,
    storeName: params.storeName?.trim() || undefined,
    unitPrice: params.unitPrice?.trim() || undefined,
    totalPrice: params.totalPrice?.trim() || undefined,
  };
}

export function getSentimentTagById(id: SentimentTagId): SentimentTag {
  return SENTIMENT_TAGS.find((t) => t.id === id) ?? SENTIMENT_TAGS[0];
}
