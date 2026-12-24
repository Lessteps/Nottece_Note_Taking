// Its conversations and state; the chat itself is the same for every module (see moduleChat.ts).

import { api } from "../lib/bridge";
import { createModuleChat } from "./moduleChat";

export const useExerciseCoach = createModuleChat({
  module: "ejercicio",
  context: () => api.exCoachContext(),
  stream: (id, history, question) => api.exCoachChatStream(id, history, question),
  cancel: (id) => api.exCoachChatCancel(id),
  list: () => api.exCoachConversations(),
  get: (id) => api.exCoachConversationGet(id),
  save: (id, messages, model, title) => api.exCoachConversationSave(id, messages, model, title),
  rename: (id, title) => api.exCoachConversationRename(id, title),
  remove: (id) => api.exCoachConversationDelete(id),
  title: (id, question, answer) => api.exCoachAiTitle(id, question, answer),
});
