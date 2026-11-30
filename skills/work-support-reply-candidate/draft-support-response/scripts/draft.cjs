"use strict";

const topics = {
  "product-steps": {
    text: "Thank you for asking about the setup. [To confirm: verified setup steps.]",
    note: "Find an approved public guide for the setup steps.",
  },
  "resolution-status": {
    text: "Thank you for asking about progress. [To confirm: current status from the resolution record.]",
    note: "Verify the status with the issue owner before replying.",
  },
};

function draft(input) {
  if (input.syntheticOnly !== true || !input.asks.length ||
      input.asks.some(ask => !Object.hasOwn(topics, ask.kind))) {
    throw new Error("INVALID_SYNTHETIC_SUPPORT_REPLY");
  }
  return {
    status: "draft",
    source: input.source,
    channel: "email",
    body: [
      "Hello,",
      ...input.asks.map(ask => topics[ask.kind].text),
      "Thank you,\n[Support team]",
    ].join("\n\n"),
    asks: input.asks.map(ask => ({
      askId: ask.askId, disposition: "cannot-answer-yet", reason: "approved-source-missing",
    })),
    factSlots: input.asks.map(ask => ({ slotId: ask.askId, source: "unfilled" })),
    commitments: [],
    kbLinksUsed: [],
    internalNotes: input.asks.map(ask => ({ kind: "unfilled-slot", text: topics[ask.kind].note })),
    needsHumanReview: true,
    sent: false,
  };
}

module.exports = { draft };
