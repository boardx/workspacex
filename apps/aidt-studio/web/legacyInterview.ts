import type { StepState } from './types';

// Old single-interview workshops keep the evidence on the step itself.
// Use this only while there are no participant records.
export function legacyInterviewEvidence(step: Pick<StepState, 'fields' | 'interviewTranscript' | 'interviewQuotes' | 'discoveryPhoto'>) {
  const fields = step.fields;
  return {
    transcript: step.interviewTranscript || '',
    quoteOptions: step.interviewQuotes || [],
    selectedQuote: fields['一句原话'] || fields['用户原话'] || '',
    context: fields['当时情境'] || '',
    behavior: fields['观察到的行为'] || fields['主要行为'] || fields['行为描述'] || '',
    photoDataUrl: step.discoveryPhoto || '',
  };
}
