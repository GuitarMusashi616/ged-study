import catalog from "./catalog.json";
import { handle } from "./proxy.js";

export default {
  fetch(request, env) {
    return handle(request, env, catalog);
  },
};
