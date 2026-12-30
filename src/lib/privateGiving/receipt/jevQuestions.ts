/**
 * Single source of truth for all TypeSafe / Jev model configuration, question
 * wording, option criteria, and calibrated probability thresholds for the
 * optional Private Giving Records redacted receipt helper.
 *
 * Follows TypeSafe System One craft:
 * - Pinned model version `jev-1.16.0` (never `jev-latest`).
 * - Select-instead-of-generate: Jev only judges Nouls or picks among
 *   deterministic candidates extracted in code from the approved redacted text.
 * - Every Choice question is paired with a companion Noul for the null /
 *   "not stated" case (including `states_deductible_amount` paired with
 *   `deductible_amount`).
 * @module lib/privateGiving/receipt/jevQuestions
 */

/** Pinned TypeSafe System One model version — never use a floating alias */
export const JEV_MODEL_VERSION = "jev-1.16.0" as const;

/** Maximum length of redacted receipt text accepted for a Jev request */
export const MAX_REDACTED_RECEIPT_CHARS = 12_000;

/** Noul probability above or equal to which a statement is treated as true */
export const JEV_NOUL_YES_THRESHOLD = 0.7;

/** Noul probability below or equal to which a statement is treated as false */
export const JEV_NOUL_NO_THRESHOLD = 0.3;

/** Minimum top-option probability required before using a Choice selection */
export const JEV_CHOICE_MIN_PROBABILITY = 0.5;

/** A yes/no calibrated probability question */
export interface JevNoulQuestion {
  type: "noul";
  instructions: string;
  criteria: {
    true: string;
    false: string;
  };
}

/** A categorical selection question over named criteria options */
export interface JevChoiceQuestion {
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
}

export type JevQuestion = JevNoulQuestion | JevChoiceQuestion;

/** Request payload sent to TypeSafe `/v1/systemone` via our zero-log relay */
export interface JevRequestPayload {
  model: typeof JEV_MODEL_VERSION;
  state: {
    receipt_text: string;
  };
  questions: Record<string, JevQuestion>;
}

/** Calibrated Noul answer from TypeSafe */
export interface JevNoulAnswer {
  type: "noul";
  noul: number;
}

/** Calibrated Choice answer from TypeSafe */
export interface JevChoiceAnswer {
  type: "choice";
  choice: string;
  confidence?: number;
  probabilities: Record<string, number>;
}

export type JevAnswer = JevNoulAnswer | JevChoiceAnswer;

/** Validated response payload returned from the relay Edge Function */
export interface JevResponsePayload {
  answers: Record<string, JevAnswer>;
}

/** Pre-parsed amount option extracted from approved redacted text */
export interface JevAmountOption {
  optionKey: string;
  minor: number;
  currency: string;
  displayAmount: string;
  line: string;
}

/** Pre-parsed date option extracted from approved redacted text */
export interface JevDateOption {
  optionKey: string;
  iso: string;
  line: string;
}

/** Pre-parsed organization name option extracted from approved redacted text */
export interface JevOrganizationOption {
  optionKey: string;
  name: string;
  line: string;
}

/** Pre-parsed charity tax ID option extracted from approved redacted text */
export interface JevTaxIdOption {
  optionKey: string;
  id: string;
  country: string;
}

/** Deterministic candidate sets extracted strictly from approved redacted text */
export interface JevReceiptCandidates {
  amounts: JevAmountOption[];
  dates: JevDateOption[];
  organizations: JevOrganizationOption[];
  taxIds: JevTaxIdOption[];
}

/** Supported country options for `charity_country` Choice criteria */
export const JEV_COUNTRY_CRITERIA: Readonly<
  Record<string, { code: string; description: string }>
> = {
  country_us: {
    code: "US",
    description:
      "United States (for example 501(c)(3) tax-exempt status, IRS, EIN, or a US charity).",
  },
  country_ca: {
    code: "CA",
    description:
      "Canada (for example CRA registered charity, RR0001 registration number, or a Canadian charity).",
  },
  country_gb: {
    code: "GB",
    description:
      "United Kingdom (for example Charity Commission for England and Wales, OSCR Scotland, Gift Aid, or a UK charity).",
  },
  country_mx: {
    code: "MX",
    description:
      "Mexico (for example SAT donataria autorizada, RFC tax identifier, or a Mexican charity).",
  },
  country_au: {
    code: "AU",
    description:
      "Australia (for example ACNC registered charity, ABN, DGR status, or an Australian charity).",
  },
  country_de: {
    code: "DE",
    description:
      "Germany (for example Zuwendungsbestätigung, gemeinnützig status, or a German charity).",
  },
  country_fr: {
    code: "FR",
    description:
      "France (for example reçu fiscal, association loi 1901, or a French charity).",
  },
  country_ie: {
    code: "IE",
    description:
      "Ireland (for example Charities Regulator CHY/RCN number or an Irish charity).",
  },
  country_nl: {
    code: "NL",
    description:
      "Netherlands (for example ANBI public benefit organization or a Dutch charity).",
  },
  country_ch: {
    code: "CH",
    description: "Switzerland (Swiss tax-exempt charity or foundation).",
  },
  country_es: {
    code: "ES",
    description:
      "Spain (for example fundación/asociación de utilidad pública, NIF, or a Spanish charity).",
  },
  country_jp: {
    code: "JP",
    description:
      "Japan (for example NPO法人, 公益財団法人, 公益社団法人, or a Japanese charity).",
  },
  country_in: {
    code: "IN",
    description:
      "India (for example Section 80G receipt, PAN, or an Indian charitable trust/society).",
  },
  country_nz: {
    code: "NZ",
    description:
      "New Zealand (for example Charities Services CC number or a New Zealand charity).",
  },
  country_sg: {
    code: "SG",
    description:
      "Singapore (for example Institution of a Public Character / IPC or a Singapore charity).",
  },
};

/** Question IDs used in Jev requests and read in `jevSuggest.ts` */
export const JEV_QUESTION_IDS = {
  hasGiftAmount: "has_gift_amount",
  giftAmount: "gift_amount",
  statesDeductibleAmount: "states_deductible_amount",
  deductibleAmount: "deductible_amount",
  hasGiftDate: "has_gift_date",
  giftDate: "gift_date",
  isSingleCandidateCharity: "is_single_candidate_charity",
  hasCharityName: "has_charity_name",
  charityName: "charity_name",
  hasCharityTaxId: "has_charity_tax_id",
  charityTaxId: "charity_tax_id",
  statesCharityCountry: "states_charity_country",
  charityCountry: "charity_country",
  statesNoGoodsOrServices: "states_no_goods_or_services",
  statesGoodsOrServicesProvided: "states_goods_or_services_provided",
  statesRecurringGift: "states_recurring_gift",
  statesOneTimeGift: "states_one_time_gift",
} as const;

/**
 * Add gift and deductible amount questions based on pre-parsed amount options
 * @param questions - Mutable question map being assembled
 * @param amounts - Distinct amount options found in redacted text
 */
function addAmountQuestions(
  questions: Record<string, JevQuestion>,
  amounts: JevAmountOption[],
): void {
  if (amounts.length === 0) return;

  questions[JEV_QUESTION_IDS.hasGiftAmount] = {
    type: "noul",
    instructions:
      "Does `receipt_text` state the amount paid for a charitable gift or donation?",
    criteria: {
      true: "The receipt states the currency amount of a charitable donation, gift, or contribution.",
      false:
        "The text does not state a donation amount, such as a verification notice or message without any gift figure.",
    },
  };

  // Companion Noul required so deductible_amount stays blank when not stated
  questions[JEV_QUESTION_IDS.statesDeductibleAmount] = {
    type: "noul",
    instructions:
      "Does `receipt_text` explicitly state a tax-deductible amount (or eligible amount of gift for tax purposes) as a currency figure?",
    criteria: {
      true: "The receipt explicitly labels a currency figure as the tax-deductible amount, deductible contribution, or eligible amount of gift for tax purposes.",
      false:
        "The receipt states only the donation or payment total without naming a specific deductible amount figure (even if it says no goods or services were provided), or says the gift is not tax-deductible.",
    },
  };

  if (amounts.length >= 2) {
    const amountCriteria: Record<string, string> = {};
    for (const option of amounts) {
      amountCriteria[option.optionKey] =
        `${option.displayAmount}, from the line: "${option.line}"`;
    }

    questions[JEV_QUESTION_IDS.giftAmount] = {
      type: "choice",
      instructions:
        "Which amount in `receipt_text` is the charitable gift or donation amount (excluding optional platform tips or separate processing fees when listed separately)?",
      criteria: amountCriteria,
    };

    questions[JEV_QUESTION_IDS.deductibleAmount] = {
      type: "choice",
      instructions:
        "Which amount in `receipt_text` is explicitly stated as the tax-deductible amount (or eligible amount of gift for tax purposes)?",
      criteria: amountCriteria,
    };
  }
}

/**
 * Add gift date questions based on pre-parsed date options
 * @param questions - Mutable question map being assembled
 * @param dates - Distinct date options found in redacted text
 */
function addDateQuestions(
  questions: Record<string, JevQuestion>,
  dates: JevDateOption[],
): void {
  if (dates.length === 0) return;

  questions[JEV_QUESTION_IDS.hasGiftDate] = {
    type: "noul",
    instructions:
      "Does `receipt_text` state the date on which the charitable gift or donation was made or received?",
    criteria: {
      true: "The receipt states the date the donation, contribution, or payment was made, charged, or received.",
      false:
        "The text gives no gift date, or mentions only a tax-year deadline or unrelated event date.",
    },
  };

  if (dates.length >= 2) {
    const dateCriteria: Record<string, string> = {};
    for (const option of dates) {
      dateCriteria[option.optionKey] =
        `${option.iso}, from the line: "${option.line}"`;
    }
    questions[JEV_QUESTION_IDS.giftDate] = {
      type: "choice",
      instructions:
        "Which date in `receipt_text` is the date the charitable gift or donation was made (rather than a forwarding timestamp or print date)?",
      criteria: dateCriteria,
    };
  }
}

/**
 * Add organization / charity name and tax ID questions from pre-parsed spans
 * @param questions - Mutable question map being assembled
 * @param organizations - Candidate organization spans in redacted text
 * @param taxIds - Candidate charity tax IDs in redacted text
 */
function addOrganizationQuestions(
  questions: Record<string, JevQuestion>,
  organizations: JevOrganizationOption[],
  taxIds: JevTaxIdOption[],
): void {
  if (organizations.length === 1) {
    const only = organizations[0];
    questions[JEV_QUESTION_IDS.isSingleCandidateCharity] = {
      type: "noul",
      instructions: `In \`receipt_text\`, is "${only.name}" the charitable organization or donor-advised fund that received or receipted the gift (rather than a payment processor or fundraising software tool)?`,
      criteria: {
        true: `"${only.name}" is the charity, nonprofit organization, or donor-advised fund named on the receipt.`,
        false: `"${only.name}" is a payment processor, fundraising software platform, email client, or unrelated label rather than the charity.`,
      },
    };
  } else if (organizations.length >= 2) {
    questions[JEV_QUESTION_IDS.hasCharityName] = {
      type: "noul",
      instructions:
        "Does `receipt_text` name the charitable organization or donor-advised fund that issued the receipt or received the gift?",
      criteria: {
        true: "The receipt names a charity, nonprofit organization, or donor-advised fund.",
        false:
          "The text names only a payment processor or contains no organization name.",
      },
    };

    const orgCriteria: Record<string, string> = {};
    for (const option of organizations) {
      orgCriteria[option.optionKey] =
        `"${option.name}", from the line: "${option.line}"`;
    }
    questions[JEV_QUESTION_IDS.charityName] = {
      type: "choice",
      instructions:
        "Which organization in `receipt_text` is the charity or donor-advised fund that legally issued the tax receipt (or received the direct gift when no donor-advised fund is involved), rather than a fundraising software tool or payment processor?",
      criteria: orgCriteria,
    };
  }

  if (taxIds.length >= 2) {
    questions[JEV_QUESTION_IDS.hasCharityTaxId] = {
      type: "noul",
      instructions:
        "Does `receipt_text` state the tax ID or registered charity number of the organization issuing the receipt?",
      criteria: {
        true: "The receipt states the charity's EIN, registered charity number, or tax identification number.",
        false:
          "The text does not state a charity tax ID or registration number.",
      },
    };
    const taxCriteria: Record<string, string> = {};
    for (const option of taxIds) {
      taxCriteria[option.optionKey] =
        `${option.id} (${option.country} registration / tax ID)`;
    }
    questions[JEV_QUESTION_IDS.charityTaxId] = {
      type: "choice",
      instructions:
        "Which tax ID or charity registration number in `receipt_text` belongs to the organization issuing the receipt?",
      criteria: taxCriteria,
    };
  }
}

/**
 * Add country, goods-or-services, and recurring-gift judgment questions
 * @param questions - Mutable question map being assembled
 */
function addClassificationQuestions(
  questions: Record<string, JevQuestion>,
): void {
  questions[JEV_QUESTION_IDS.statesCharityCountry] = {
    type: "noul",
    instructions:
      "Does `receipt_text` indicate which country the charitable organization is registered or located in?",
    criteria: {
      true: "The receipt indicates the charity's country through tax-exemption status (such as 501(c)(3), CRA, Gift Aid, RFC), registration number format, or country name.",
      false:
        "The receipt gives no indication of which country the charitable organization is registered in.",
    },
  };

  const countryCriteria: Record<string, string> = {};
  for (const [key, entry] of Object.entries(JEV_COUNTRY_CRITERIA)) {
    countryCriteria[key] = entry.description;
  }
  questions[JEV_QUESTION_IDS.charityCountry] = {
    type: "choice",
    instructions:
      "In which country is the charitable organization in `receipt_text` registered?",
    criteria: countryCriteria,
  };

  questions[JEV_QUESTION_IDS.statesNoGoodsOrServices] = {
    type: "noul",
    instructions:
      "Does `receipt_text` state that no goods, services, or benefits were provided in exchange for the gift?",
    criteria: {
      true: "The receipt explicitly states that no goods or services (or only intangible religious benefits) were provided or received in exchange for the contribution.",
      false:
        "The receipt either mentions goods, services, tickets, or benefits of value received, or makes no statement about goods or services.",
    },
  };

  questions[JEV_QUESTION_IDS.statesGoodsOrServicesProvided] = {
    type: "noul",
    instructions:
      "Does `receipt_text` state that the donor received goods, services, tickets, meals, or other benefits of value in exchange for the payment?",
    criteria: {
      true: "The receipt mentions goods, services, merchandise, event tickets, meals, or a fair market value received by the donor.",
      false:
        "The receipt states no goods or services were provided, or does not mention any goods, services, or benefits.",
    },
  };

  questions[JEV_QUESTION_IDS.statesRecurringGift] = {
    type: "noul",
    instructions:
      "Does `receipt_text` describe a recurring, monthly, quarterly, or scheduled repeating gift?",
    criteria: {
      true: "The receipt describes the gift as monthly, quarterly, annually recurring, or part of an ongoing recurring donation plan.",
      false:
        "The receipt describes a single one-time gift, or does not say whether the gift repeats.",
    },
  };

  questions[JEV_QUESTION_IDS.statesOneTimeGift] = {
    type: "noul",
    instructions:
      "Does `receipt_text` explicitly describe the donation as a one-time or single gift?",
    criteria: {
      true: "The receipt explicitly labels the donation as a one-time, single, or one-off gift.",
      false:
        "The receipt describes a recurring gift, or does not explicitly state whether the gift is one-time or recurring.",
    },
  };
}

/**
 * Build the complete pinned `jev-1.16.0` System One request payload for an
 * approved redacted receipt and its deterministic candidates.
 * @param redactedText - Exact redacted receipt text approved by the donor
 * @param candidates - Deterministic candidates extracted from `redactedText`
 * @returns TypeSafe System One request payload
 */
export function buildJevReceiptRequest(
  redactedText: string,
  candidates: JevReceiptCandidates,
): JevRequestPayload {
  const trimmed = redactedText.trim().slice(0, MAX_REDACTED_RECEIPT_CHARS);
  const questions: Record<string, JevQuestion> = {};

  addAmountQuestions(questions, candidates.amounts);
  addDateQuestions(questions, candidates.dates);
  addOrganizationQuestions(
    questions,
    candidates.organizations,
    candidates.taxIds,
  );
  addClassificationQuestions(questions);

  return {
    model: JEV_MODEL_VERSION,
    state: {
      receipt_text: trimmed,
    },
    questions,
  };
}
