import type { ChannelType, ServerTemplate } from "@discord-clone/shared";

export interface TemplateChannel {
  name: string;
  type: ChannelType;
  position: number;
}

export interface ServerTemplateDefinition {
  textChannels: TemplateChannel[];
  voiceChannels: TemplateChannel[];
}

function channels(type: ChannelType, names: string[]): TemplateChannel[] {
  return names.map((name, position) => ({ name, type, position }));
}

export const serverTemplates = {
  GAMING: {
    textChannels: channels("TEXT", ["general", "game-chat", "clips"]),
    voiceChannels: channels("VOICE", ["General Voice", "Team 1", "Team 2"])
  },
  FRIENDS: {
    textChannels: channels("TEXT", ["general", "media"]),
    voiceChannels: channels("VOICE", ["Hangout", "Watch Together"])
  },
  STUDY_GROUP: {
    textChannels: channels("TEXT", ["general", "questions", "resources"]),
    voiceChannels: channels("VOICE", ["Study Room", "Discussion"])
  },
  COMMUNITY: {
    textChannels: channels("TEXT", ["rules", "announcements", "general", "introductions"]),
    voiceChannels: channels("VOICE", ["General Voice"])
  },
  CREATOR: {
    textChannels: channels("TEXT", ["announcements", "general", "feedback"]),
    voiceChannels: channels("VOICE", ["Community Lounge"])
  },
  CREATE_MY_OWN: {
    textChannels: channels("TEXT", ["general"]),
    voiceChannels: channels("VOICE", ["General Voice"])
  }
} satisfies Record<ServerTemplate, ServerTemplateDefinition>;
