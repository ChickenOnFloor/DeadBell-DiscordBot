// Registers a bundled font so canvas text renders on any host, even Linux
// containers (e.g. Render) that ship no system fonts. Import for the FONT name.
import { GlobalFonts } from "@napi-rs/canvas";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
export const FONT = "Deadbell";

let ok = false;
try {
  ok = GlobalFonts.registerFromPath(join(here, "fonts", "DeadbellSerif.ttf"), FONT);
} catch (e) {
  console.warn("font register failed:", e.message);
}
if (!ok) console.warn("Bundled font not registered — captcha/level-card text may be blank on this host.");
