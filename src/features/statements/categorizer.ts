import type { Category } from '@/db/schema';
import type { NewCategorySpec } from '@/features/statements/types';

interface CategoryRule {
  defaultId: string;
  keywords: readonly string[];
}

const CATEGORY_RULES: readonly CategoryRule[] = [
  {
    defaultId: 'cat_salary',
    keywords: ['salary', 'wages', 'payroll', 'stipend', 'remuneration'],
  },
  {
    defaultId: 'cat_interest',
    keywords: ['interest', 'cashback', 'dividend'],
  },
  {
    defaultId: 'cat_food',
    keywords: [
      'food',
      'drink',
      'dining',
      'restaurant',
      'cafe',
      'coffee',
      'starbucks',
      'swiggy',
      'zomato',
      'uber eats',
      'doordash',
      'grubhub',
      'grocery',
      'groceries',
      'supermarket',
      'bakery',
      'pizza',
      'burger',
      'mcdonald',
      'kfc',
      'domino',
      'blinkit',
      'zepto',
      'instamart',
      'bigbasket',
    ],
  },
  {
    defaultId: 'cat_transport',
    keywords: [
      'transport',
      'travel',
      'uber',
      'ola',
      'lyft',
      'rapido',
      'taxi',
      'cab',
      'metro',
      'bus',
      'train',
      'rail',
      'irctc',
      'flight',
      'airline',
      'indigo',
      'air india',
      'fuel',
      'petrol',
      'diesel',
      'gas station',
      'shell',
      'parking',
      'toll',
      'fastag',
    ],
  },
  {
    defaultId: 'cat_bills',
    keywords: [
      'bill',
      'bills',
      'utility',
      'utilities',
      'electricity',
      'power',
      'water',
      'gas',
      'internet',
      'broadband',
      'wifi',
      'mobile',
      'phone',
      'recharge',
      'airtel',
      'jio',
      'vodafone',
      'verizon',
      'at&t',
      't-mobile',
      'insurance',
      'tax',
      'emi',
      'loan',
    ],
  },
  {
    defaultId: 'cat_shopping',
    keywords: [
      'shopping',
      'shop',
      'amazon',
      'flipkart',
      'myntra',
      'ajio',
      'meesho',
      'nykaa',
      'walmart',
      'target',
      'ikea',
      'zara',
      'h&m',
      'nike',
      'adidas',
      'apparel',
      'clothing',
      'electronics',
      'apple store',
    ],
  },
  {
    defaultId: 'cat_health',
    keywords: [
      'health',
      'medical',
      'medicine',
      'pharmacy',
      'chemist',
      'apollo',
      'medplus',
      '1mg',
      'pharmeasy',
      'hospital',
      'clinic',
      'doctor',
      'dental',
      'lab',
      'diagnostic',
      'fitness',
      'gym',
    ],
  },
  {
    defaultId: 'cat_fun',
    keywords: [
      'fun',
      'entertainment',
      'movie',
      'cinema',
      'pvr',
      'inox',
      'bookmyshow',
      'netflix',
      'spotify',
      'prime video',
      'hotstar',
      'disney',
      'youtube',
      'gaming',
      'steam',
      'playstation',
      'concert',
      'event',
    ],
  },
  {
    defaultId: 'cat_home',
    keywords: [
      'home',
      'house',
      'rent',
      'mortgage',
      'maintenance',
      'society',
      'repair',
      'plumber',
      'electrician',
      'furniture',
      'urban company',
      'appliance',
    ],
  },
  {
    defaultId: 'cat_education',
    keywords: [
      'education',
      'school',
      'college',
      'university',
      'tuition',
      'course',
      'udemy',
      'coursera',
      'edx',
      'book',
      'books',
      'stationery',
      'exam',
    ],
  },
];

const NEW_CATEGORY_PALETTE = [
  { emoji: '📌', color: '#0EA5E9' },
  { emoji: '💼', color: '#6366F1' },
  { emoji: '🎁', color: '#EC4899' },
  { emoji: '🐾', color: '#F59E0B' },
  { emoji: '✈️', color: '#14B8A6' },
  { emoji: '☕', color: '#F97316' },
];

const GENERIC_UNKNOWN_LABELS = new Set([
  '',
  'other',
  'others',
  'uncategorized',
  'uncategorised',
  'misc',
  'miscellaneous',
  'general',
  'unknown',
  'none',
  'n/a',
  'na',
  '-',
  '--',
]);

export interface CategoryResolution {
  categoryId: string | null;
  pendingCategoryKey: string | null;
  categoryName: string;
  categoryEmoji: string;
  categoryColor: string;
  fellBackToOther: boolean;
}

export function findOtherCategory(
  existingCategories: readonly Category[],
): Category | null {
  return (
    existingCategories.find((c) => c.id === 'cat_other') ??
    existingCategories.find((c) => {
      const normalized = c.name.trim().toLowerCase();
      return normalized === 'other' || normalized === 'others';
    }) ??
    null
  );
}

export class StatementCategorizer {
  private readonly existing: readonly Category[];
  private readonly byLowerName = new Map<string, Category>();
  private readonly byId = new Map<string, Category>();
  private readonly otherCategory: Category | null;
  private readonly pendingByLowerName = new Map<string, NewCategorySpec>();

  constructor(existingCategories: readonly Category[]) {
    this.existing = existingCategories;
    for (const cat of existingCategories) {
      this.byLowerName.set(cat.name.trim().toLowerCase(), cat);
      this.byId.set(cat.id, cat);
    }
    this.otherCategory = findOtherCategory(existingCategories);
  }

  getNewCategories(): NewCategorySpec[] {
    return Array.from(this.pendingByLowerName.values());
  }

  resolve(
    rawCategory: string | null | undefined,
    description: string,
  ): CategoryResolution {
    const cleanedRaw = rawCategory?.trim() ?? '';
    const lowerRaw = cleanedRaw.toLowerCase();

    // 1. Exact match against existing categories by explicit category name.
    if (cleanedRaw) {
      const exact = this.byLowerName.get(lowerRaw);
      if (exact) {
        return {
          categoryId: exact.id,
          pendingCategoryKey: null,
          categoryName: exact.name,
          categoryEmoji: exact.emoji,
          categoryColor: exact.color,
          fellBackToOther: exact.id === this.otherCategory?.id,
        };
      }
    }

    // 2. If the statement gave an explicit category, try matching it via keywords
    //    (e.g. "Dining" → "Food & Drink"), or queue it as a new category.
    if (cleanedRaw && !GENERIC_UNKNOWN_LABELS.has(lowerRaw)) {
      const categoryKeywordMatch = this.matchByKeywords(lowerRaw);
      if (categoryKeywordMatch) {
        return {
          categoryId: categoryKeywordMatch.id,
          pendingCategoryKey: null,
          categoryName: categoryKeywordMatch.name,
          categoryEmoji: categoryKeywordMatch.emoji,
          categoryColor: categoryKeywordMatch.color,
          fellBackToOther: false,
        };
      }

      let pending = this.pendingByLowerName.get(lowerRaw);
      if (!pending) {
        const style =
          NEW_CATEGORY_PALETTE[
            this.pendingByLowerName.size % NEW_CATEGORY_PALETTE.length
          ];
        pending = {
          tempKey: `new_${lowerRaw}`,
          name: cleanedRaw,
          emoji: style.emoji,
          color: style.color,
        };
        this.pendingByLowerName.set(lowerRaw, pending);
      }

      return {
        categoryId: null,
        pendingCategoryKey: pending.tempKey,
        categoryName: pending.name,
        categoryEmoji: pending.emoji,
        categoryColor: pending.color,
        fellBackToOther: false,
      };
    }

    // 3. No explicit category (or generic label) → infer from description.
    const descMatch = this.matchByKeywords(description.toLowerCase());
    if (descMatch) {
      return {
        categoryId: descMatch.id,
        pendingCategoryKey: null,
        categoryName: descMatch.name,
        categoryEmoji: descMatch.emoji,
        categoryColor: descMatch.color,
        fellBackToOther: false,
      };
    }

    // 4. Fallback to "Other" when category could not be extracted properly.
    if (this.otherCategory) {
      return {
        categoryId: this.otherCategory.id,
        pendingCategoryKey: null,
        categoryName: this.otherCategory.name,
        categoryEmoji: this.otherCategory.emoji,
        categoryColor: this.otherCategory.color,
        fellBackToOther: true,
      };
    }

    return {
      categoryId: null,
      pendingCategoryKey: null,
      categoryName: 'Other',
      categoryEmoji: '🏷️',
      categoryColor: '#64748B',
      fellBackToOther: true,
    };
  }

  private matchByKeywords(text: string): Category | null {
    if (!text) {
      return null;
    }

    // Also match against any custom user category name appearing in the text.
    for (const cat of this.existing) {
      if (cat.id === this.otherCategory?.id) {
        continue;
      }
      const name = cat.name.trim().toLowerCase();
      if (name.length >= 3 && text.includes(name)) {
        return cat;
      }
    }

    for (const rule of CATEGORY_RULES) {
      if (rule.keywords.some((kw) => text.includes(kw))) {
        const target = this.byId.get(rule.defaultId);
        if (target) {
          return target;
        }
      }
    }

    return null;
  }
}
