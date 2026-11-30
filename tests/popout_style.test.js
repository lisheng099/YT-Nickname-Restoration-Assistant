import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "js", "content", "popout_style.js"), "utf8");

function loadModule() {
  const ctx = { URL, window: undefined, document: undefined, chrome: undefined };
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx);
  return ctx.PopoutStyle;
}

const PopoutStyle = loadModule();

test("parsePopoutTarget parses popout URL, watch URL, youtu.be, live URL, and raw video ID", () => {
  assert.deepEqual(
    { ...PopoutStyle.parsePopoutTarget("https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ") },
    { type: "videoId", videoId: "dQw4w9WgXcQ" },
  );
  assert.deepEqual(
    { ...PopoutStyle.parsePopoutTarget("https://www.youtube.com/watch?v=dQw4w9WgXcQ") },
    { type: "videoId", videoId: "dQw4w9WgXcQ" },
  );
  assert.deepEqual(
    { ...PopoutStyle.parsePopoutTarget("https://youtu.be/dQw4w9WgXcQ") },
    { type: "videoId", videoId: "dQw4w9WgXcQ" },
  );
  assert.deepEqual(
    { ...PopoutStyle.parsePopoutTarget("dQw4w9WgXcQ") },
    { type: "videoId", videoId: "dQw4w9WgXcQ" },
  );
  assert.equal(PopoutStyle.parsePopoutTarget(""), null);
  assert.equal(PopoutStyle.parsePopoutTarget("https://example.com/live_chat?v=dQw4w9WgXcQ"), null);
});

test("matchesPopoutLocation only matches the specified popout window and never embedded watch chat", () => {
  const target = "https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ";

  // Matching popout window
  assert.equal(
    PopoutStyle.matchesPopoutLocation("https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ", target, { isTopWindow: true }),
    true,
  );
  // Different video ID popout window -> must NOT match
  assert.equal(
    PopoutStyle.matchesPopoutLocation("https://www.youtube.com/live_chat?is_popout=1&v=OtherVideo1", target, { isTopWindow: true }),
    false,
  );
  // Embedded live_chat iframe on a normal watch page (no is_popout=1, not top window) -> must NOT match
  assert.equal(
    PopoutStyle.matchesPopoutLocation("https://www.youtube.com/live_chat?v=dQw4w9WgXcQ", target, { isTopWindow: false }),
    false,
  );
  // Regular watch page -> must NOT match
  assert.equal(
    PopoutStyle.matchesPopoutLocation("https://www.youtube.com/watch?v=dQw4w9WgXcQ", target, { isTopWindow: true }),
    false,
  );
  // Blank target -> disabled everywhere
  assert.equal(
    PopoutStyle.matchesPopoutLocation("https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ", "", { isTopWindow: true }),
    false,
  );
});

test("buildPopoutCss generates green screen and horizontal rules independently", () => {
  assert.equal(PopoutStyle.buildPopoutCss({ greenScreen: false, horizontal: false }), "");
  const green = PopoutStyle.buildPopoutCss({ greenScreen: true, horizontal: false });
  assert.match(green, /#00ff00/);
  assert.doesNotMatch(green, /flex-direction:\s*row/);

  const horiz = PopoutStyle.buildPopoutCss({ greenScreen: false, horizontal: true });
  assert.match(horiz, /flex-direction:\s*row/);
  assert.doesNotMatch(horiz, /#00ff00/);

  const both = PopoutStyle.buildPopoutCss({ greenScreen: true, horizontal: true });
  assert.match(both, /#00ff00/);
  assert.match(both, /flex-direction:\s*row/);
  assert.match(both, /#121826/);

  const transparent = PopoutStyle.buildPopoutCss({ greenScreen: true, horizontal: true, transparentBubbles: true });
  assert.match(transparent, /background:\s*#00ff00/);
  assert.doesNotMatch(transparent, /#121826/);
});
