// Its conversations and state; the chat itself is the same for every module (see moduleChat.ts).

import { api } from "../lib/bridge";
import { createModuleChat } from "./moduleChat";

export const useNutritionCoach = createModuleChat({
  module: "alimentacion",
  context: () => api.nutriCoachContext(),
  stream: (id, history, question) => api.nutriCoachChatStream(id, history, question),
  cancel: (id) => api.nutriCoachChatCancel(id),
  list: () => api.nutriCoachConversations(),
  get: (id) => api.nutriCoachConversationGet(id),
  save: (id, messages, model, title) => api.nutriCoachConversationSave(id, messages, model, title),
  rename: (id, title) => api.nutriCoachConversationRename(id, title),
  remove: (id) => api.nutriCoachConversationDelete(id),
  title: (id, question, answer) => api.nutriCoachAiTitle(id, question, answer),
});
