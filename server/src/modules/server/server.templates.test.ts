import { describe, expect, it } from "vitest";
import { serverTemplates } from "./server.templates.js";

describe("server templates", () => {
  it("keeps the approved template catalog and ordered channel seeds", () => {
    expect(serverTemplates).toEqual({
      GAMING: {
        textChannels: [
          { name: "general", type: "TEXT", position: 0 },
          { name: "game-chat", type: "TEXT", position: 1 },
          { name: "clips", type: "TEXT", position: 2 }
        ],
        voiceChannels: [
          { name: "General Voice", type: "VOICE", position: 0 },
          { name: "Team 1", type: "VOICE", position: 1 },
          { name: "Team 2", type: "VOICE", position: 2 }
        ]
      },
      FRIENDS: {
        textChannels: [
          { name: "general", type: "TEXT", position: 0 },
          { name: "media", type: "TEXT", position: 1 }
        ],
        voiceChannels: [
          { name: "Hangout", type: "VOICE", position: 0 },
          { name: "Watch Together", type: "VOICE", position: 1 }
        ]
      },
      STUDY_GROUP: {
        textChannels: [
          { name: "general", type: "TEXT", position: 0 },
          { name: "questions", type: "TEXT", position: 1 },
          { name: "resources", type: "TEXT", position: 2 }
        ],
        voiceChannels: [
          { name: "Study Room", type: "VOICE", position: 0 },
          { name: "Discussion", type: "VOICE", position: 1 }
        ]
      },
      COMMUNITY: {
        textChannels: [
          { name: "rules", type: "TEXT", position: 0 },
          { name: "announcements", type: "TEXT", position: 1 },
          { name: "general", type: "TEXT", position: 2 },
          { name: "introductions", type: "TEXT", position: 3 }
        ],
        voiceChannels: [{ name: "General Voice", type: "VOICE", position: 0 }]
      },
      CREATOR: {
        textChannels: [
          { name: "announcements", type: "TEXT", position: 0 },
          { name: "general", type: "TEXT", position: 1 },
          { name: "feedback", type: "TEXT", position: 2 }
        ],
        voiceChannels: [{ name: "Community Lounge", type: "VOICE", position: 0 }]
      },
      CREATE_MY_OWN: {
        textChannels: [{ name: "general", type: "TEXT", position: 0 }],
        voiceChannels: [{ name: "General Voice", type: "VOICE", position: 0 }]
      }
    });
  });
});
