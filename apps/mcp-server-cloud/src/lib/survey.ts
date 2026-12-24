// The survey gate and survey links are off unless they are configured. There is
// no survey page and nothing in this repo records an answer, so a gate that is
// on by default would refuse a user's 20th call and every call after it.
//
// Read at call time, like lib/paywall.ts, so it reflects the live environment.

/** Where a survey can be answered, or undefined when there is no such page. */
export function surveyUrl(): string | undefined {
  return process.env.SURVEY_URL || undefined;
}

/** Needs both variables: a gate without a page to clear it would only block. */
export function isSurveyGateOn(): boolean {
  return process.env.SURVEY_GATE_ENABLED === "1" && surveyUrl() !== undefined;
}
