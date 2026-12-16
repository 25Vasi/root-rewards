/**
 * Ask Leafy (/recommend) UI regressions: compact ask/photo, closed voice help,
 * collapsible mobile section nav, match-photo loading, how-it-works tip,
 * clear photo / start over, share, connected matches→nearby, eco/match badges,
 * separate mobile camera and gallery file inputs (shared handler),
 * desktop file picker without capture,
 * and always-visible photo picker helper (gallery + Google Photos note).
 *
 * Run: npx mocha tests/ask-leafy-ui.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const pageSource = readFileSync(
  join(root, "src/app/(marketing)/recommend/page.tsx"),
  "utf8"
);
const examplesSource = readFileSync(
  join(root, "src/components/recommend/ask-leafy-examples.tsx"),
  "utf8"
);
const sectionNavSource = readFileSync(
  join(root, "src/components/recommend/ask-leafy-section-nav.tsx"),
  "utf8"
);
const globalsSource = readFileSync(
  join(root, "src/app/globals.css"),
  "utf8"
);

describe("Ask Leafy example chips", () => {
  it("exports concrete starter questions with budgets", async () => {
    const { ASK_LEAFY_EXAMPLES } = await import(
      "@/components/recommend/ask-leafy-examples-data"
    );
    assert.ok(Array.isArray(ASK_LEAFY_EXAMPLES));
    assert.equal(ASK_LEAFY_EXAMPLES.length, 4);
    for (const example of ASK_LEAFY_EXAMPLES) {
      assert.ok(example.label, "label required");
      assert.ok(
        typeof example.query === "string" && example.query.length >= 40,
        `${example.id} should be a concrete question`
      );
      assert.match(
        example.query,
        /\?|under £|£\d+/,
        "query should feel concrete"
      );
      assert.ok(Number.isFinite(example.budget) && example.budget > 0);
    }
    const labels = ASK_LEAFY_EXAMPLES.map((e) => e.label);
    for (const expected of [
      "Eco alternatives",
      "Local options",
      "Materials",
      "Care tips",
    ]) {
      assert.ok(labels.includes(expected), `missing chip ${expected}`);
    }
  });

  it("page fills the question box, focuses it, and highlights on chip select", () => {
    assert.match(pageSource, /function fillExampleQuestion/);
    assert.match(pageSource, /queryRef\.current/);
    assert.match(pageSource, /el\.focus\(\)/);
    assert.match(pageSource, /setQueryHighlight\(true\)/);
    assert.match(pageSource, /animate-fb-query-glow/);
    assert.match(pageSource, /setSelectedExampleId/);
    assert.match(pageSource, /fillExampleQuestion\(example\)/);
    assert.doesNotMatch(
      pageSource,
      /onSelect=\{\(example\) => \{\s*setQuery\(example\.query\);\s*setBudget\(String\(example\.budget\)\);\s*void runRecommend/
    );
    assert.match(examplesSource, /Try asking/);
    assert.match(examplesSource, /selectedId/);
    assert.match(examplesSource, /aria-pressed=\{selected\}/);
    assert.match(globalsSource, /animate-fb-query-glow/);
  });

  it("places example chips above the question textarea", () => {
    const examplesIdx = pageSource.indexOf("<AskLeafyExamples");
    const queryIdx = pageSource.indexOf('id="rec-query"');
    assert.ok(examplesIdx > 0, "AskLeafyExamples should be rendered");
    assert.ok(queryIdx > 0, "question textarea should exist");
    assert.ok(
      examplesIdx < queryIdx,
      "example chips must appear above the question box"
    );
  });
});

describe("Ask Leafy page chrome", () => {
  it("shows a much larger Ask Leafy heading with friendly subtitle", () => {
    assert.match(
      pageSource,
      /font-heading text-4xl[\s\S]*?>\s*Ask Leafy\s*</
    );
    assert.match(
      pageSource,
      /Your friendly forest guide for eco swaps, local finds, and photo/
    );
  });

  it("renders a compact question + photo grid that stacks on mobile", () => {
    assert.match(pageSource, /Type a question/);
    assert.match(pageSource, /Upload a photo/);
    assert.match(pageSource, /lg:grid-cols-2 lg:gap-4/);
    assert.match(pageSource, /id="ask-leafy-ask"/);
    assert.match(pageSource, /Ask a question or match a photo/);
    assert.match(pageSource, /rounded-2xl border border-emerald-200\/80/);
  });

  it("makes the Ask Leafy submit action full-width and easy to tap", () => {
    assert.match(
      pageSource,
      /className="h-12 min-h-12 w-full flex-1 gap-2 rounded-2xl bg-emerald-800 text-base font-semibold[\s\S]*?sm:h-12 sm:min-h-12 sm:text-lg"/
    );
    assert.match(pageSource, /Ask Leafy/);
    assert.match(pageSource, /Leafy is thinking…/);
  });

  it("keeps Voice help closed by default as a slim collapsible row", () => {
    assert.match(pageSource, /\bEar\b/);
    assert.match(pageSource, /\bKeyboard\b/);
    assert.match(
      pageSource,
      /dictate your shopping question into the box/
    );
    assert.match(
      pageSource,
      /hear commands &amp; follow-ups after Leafy answers/
    );
    assert.match(pageSource, /toggleSpeakForInput/);
    assert.match(pageSource, /toggleListen/);
    assert.match(pageSource, /<details/);
    assert.match(pageSource, /Voice help/);
    assert.match(pageSource, /voiceDetailsRef/);
    assert.match(pageSource, /closed by default/);
    assert.match(pageSource, /min-h-10[\s\S]*Voice help/);
    // Must not force-open on first paint
    assert.doesNotMatch(
      pageSource,
      /<details[^>]*\sopen[\s>=]/
    );
  });

  it("keeps photo upload, budget, and voice preferences wired", () => {
    assert.match(pageSource, /id="rec-budget"/);
    assert.match(pageSource, /Upload a photo/);
    assert.match(pageSource, /Always read Leafy’s answers aloud/);
    assert.match(pageSource, /After speaking, listen for “Add to cart”/);
    assert.match(pageSource, /void runRecommend\(\)/);
    assert.match(pageSource, /void runVision\(\)/);
  });

  it("uses a camera input and a gallery input that share one handler", async () => {
    // All <input …> tags on the page that are type=file (including multiline JSX).
    const fileInputs = [];
    const inputTagRe = /<input\b[\s\S]*?>/g;
    let tagMatch;
    while ((tagMatch = inputTagRe.exec(pageSource)) !== null) {
      const tag = tagMatch[0];
      if (/\btype=["']file["']/.test(tag)) fileInputs.push(tag);
    }
    assert.equal(
      fileInputs.length,
      2,
      "Ask Leafy should expose a camera input and a gallery input"
    );

    const cameraTags = fileInputs.filter((tag) =>
      /capture="environment"/.test(tag)
    );
    const galleryTags = fileInputs.filter((tag) => !/\bcapture\b/.test(tag));
    assert.equal(cameraTags.length, 1, "one camera-first file input");
    assert.equal(galleryTags.length, 1, "one gallery file input without capture");

    for (const tag of fileInputs) {
      assert.match(tag, /type="file"/);
      assert.match(tag, /accept="image\/\*"/);
      assert.match(tag, /onChange=\{onPhotoInputChange\}/);
      assert.doesNotMatch(tag, /\bmultiple\b/);
      assert.doesNotMatch(tag, /\bwebkitdirectory\b/);
    }
    assert.match(cameraTags[0], /ref=\{cameraInputRef\}/);
    assert.match(galleryTags[0], /ref=\{galleryInputRef\}/);
    assert.doesNotMatch(galleryTags[0], /\bcapture\b/);

    // Only the rear-camera capture attribute. No getUserMedia / directory picker.
    assert.equal(
      (pageSource.match(/capture="environment"/g) || []).length,
      1
    );
    assert.doesNotMatch(pageSource, /capture=["'](?:user|microphone)["']/);
    assert.doesNotMatch(pageSource, /getUserMedia|mediaDevices|showOpenFilePicker/);
    assert.doesNotMatch(pageSource, /webkitdirectory/);

    const handlerStart = pageSource.indexOf("function onPhotoInputChange");
    assert.ok(handlerStart > 0, "shared photo input handler required");
    const handler = pageSource.slice(handlerStart, handlerStart + 500);
    assert.match(handler, /onFileChosen\(/);
    assert.doesNotMatch(handler, /classifyPhotoAsync|compressAskLeafyPreview/);

    // Mobile: two synchronous actions. Take a photo is hidden from sm up.
    assert.match(pageSource, /Take a photo/);
    assert.match(pageSource, /Choose from gallery/);
    assert.match(
      pageSource,
      /onClick=\{\(\) => cameraInputRef\.current\?\.click\(\)\}/
    );
    assert.match(
      pageSource,
      /onClick=\{\(\) => galleryInputRef\.current\?\.click\(\)\}/
    );
    const galleryClicks = pageSource.match(
      /galleryInputRef\.current\?\.click\(\)/g
    );
    assert.ok(
      galleryClicks && galleryClicks.length >= 2,
      "gallery input is opened by Choose from gallery and the desktop picker"
    );
    assert.equal(
      (pageSource.match(/cameraInputRef\.current\?\.click\(\)/g) || []).length,
      1,
      "only Take a photo opens the camera input"
    );
    assert.doesNotMatch(
      pageSource,
      /setTimeout\([^)]*(?:cameraInputRef|galleryInputRef)/
    );

    const takeIdx = pageSource.indexOf("Take a photo");
    const galleryLabelIdx = pageSource.indexOf("Choose from gallery");
    const mobileBlock = pageSource.slice(
      pageSource.lastIndexOf("sm:hidden", takeIdx),
      galleryLabelIdx + "Choose from gallery".length
    );
    assert.match(mobileBlock, /sm:hidden/);
    assert.match(mobileBlock, /cameraInputRef\.current\?\.click\(\)/);
    assert.match(mobileBlock, /Choose from gallery/);
    assert.match(mobileBlock, /galleryInputRef\.current\?\.click\(\)/);
    assert.ok(
      mobileBlock.indexOf("Take a photo") < mobileBlock.indexOf("Choose from gallery"),
      "Take a photo is listed before Choose from gallery"
    );

    // Desktop drop zone + Choose photo stay on the gallery input (no capture).
    const dropIdx = pageSource.indexOf("Drop or choose a photo");
    const dropBlock = pageSource.slice(
      pageSource.lastIndexOf("<button", dropIdx),
      dropIdx
    );
    assert.match(dropBlock, /sm:flex/);
    assert.match(dropBlock, /galleryInputRef\.current\?\.click\(\)/);
    assert.doesNotMatch(dropBlock, /cameraInputRef/);
    const chooseIdx = pageSource.indexOf("Choose photo");
    const chooseBlock = pageSource.slice(
      pageSource.lastIndexOf("hidden sm:block", chooseIdx),
      chooseIdx
    );
    assert.match(chooseBlock, /hidden sm:block/);
    assert.match(chooseBlock, /galleryInputRef\.current\?\.click\(\)/);
    assert.doesNotMatch(chooseBlock, /cameraInputRef/);

    // DOM assert under a mobile-emulated viewport (iPhone-ish width).
    // The native OS sheet can only be confirmed on a real device; this checks
    // the HTML attributes that choose camera-first vs gallery.
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const { JSDOM } = require("jsdom");
    const dom = new JSDOM(
      `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1" /></head><body></body></html>`,
      {
        url: "http://localhost/recommend",
        pretendToBeVisual: true,
        beforeParse(window) {
          Object.defineProperty(window, "innerWidth", {
            configurable: true,
            value: 390,
          });
          Object.defineProperty(window, "innerHeight", {
            configurable: true,
            value: 844,
          });
        },
      }
    );
    assert.equal(dom.window.innerWidth, 390);

    function mountFromTag(tag) {
      const input = dom.window.document.createElement("input");
      input.type = "file";
      const accept = tag.match(/accept="([^"]*)"/);
      const capture = tag.match(/capture="([^"]*)"/);
      if (accept) input.accept = accept[1];
      if (capture) input.setAttribute("capture", capture[1]);
      dom.window.document.body.appendChild(input);
      return input;
    }

    const camera = mountFromTag(cameraTags[0]);
    const gallery = mountFromTag(galleryTags[0]);
    assert.equal(camera.getAttribute("type"), "file");
    assert.equal(camera.getAttribute("accept"), "image/*");
    assert.equal(camera.getAttribute("capture"), "environment");
    assert.equal(gallery.getAttribute("type"), "file");
    assert.equal(gallery.getAttribute("accept"), "image/*");
    assert.equal(gallery.hasAttribute("capture"), false);
    assert.equal(gallery.getAttribute("capture"), null);
  });

  it("shows an always-visible photo picker hint under Choose photo", () => {
    assert.match(pageSource, /AskLeafyPhotoPickerHint/);
    assert.match(pageSource, /Choose photo/);
    assert.match(pageSource, /Take a photo/);
    assert.match(pageSource, /Choose from gallery/);
    // Hint must not gate the picker click (synchronous input.click in handler).
    assert.match(
      pageSource,
      /onClick=\{\(\) => cameraInputRef\.current\?\.click\(\)\}/
    );
    assert.match(
      pageSource,
      /onClick=\{\(\) => galleryInputRef\.current\?\.click\(\)\}/
    );
    assert.doesNotMatch(
      pageSource,
      /setTimeout\([^)]*(?:cameraInputRef|galleryInputRef)/
    );

    const hintSource = readFileSync(
      join(root, "src/components/recommend/ask-leafy-photo-picker-hint.tsx"),
      "utf8"
    );
    assert.match(
      hintSource,
      /Take a photo or choose one from your gallery/
    );
    assert.match(hintSource, /Google Photos account/);
    assert.match(hintSource, /dismiss it and pick from your device/);
    // Always visible — not a blocking modal / details gate.
    assert.doesNotMatch(hintSource, /<details|<dialog|modal/i);
    // Must not duplicate the How it works tip.
    assert.doesNotMatch(hintSource, /How it works|Match photo|Grok Vision/i);

    const chooseIdx = pageSource.indexOf("Choose photo");
    const hintIdx = pageSource.indexOf("<AskLeafyPhotoPickerHint");
    assert.ok(chooseIdx > 0, "Choose photo button required");
    assert.ok(hintIdx > 0, "photo picker hint required");
    assert.ok(
      hintIdx > chooseIdx,
      "hint should sit under / after Choose photo"
    );
  });

  it("groups results, nearest store, and next steps with anchors", () => {
    assert.match(pageSource, /id="ask-leafy-results"/);
    assert.match(pageSource, /id="ask-leafy-nearest-store"/);
    assert.match(pageSource, /id="ask-leafy-next-steps"/);
    assert.match(pageSource, /function scrollToResults/);
    assert.match(pageSource, /scrollToResults\(\)/);
    assert.match(pageSource, /smoothScrollBehavior/);
    assert.match(pageSource, /Shop these nearby/);
    assert.match(pageSource, /continue from your matches/);

    const resultsMarker = 'id="ask-leafy-results"';
    const visionBlock = pageSource.slice(
      pageSource.indexOf("{!thinking && mode === \"vision\" && vision && ("),
      pageSource.indexOf("{!thinking && mode === \"text\" && result && (")
    );
    const cardsIdx = visionBlock.indexOf("<AskLeafyResultCards");
    const nearestIdx = visionBlock.indexOf("VisionNearestStorePanel");
    const nextIdx = visionBlock.indexOf("<AskLeafyNextSteps");
    assert.ok(cardsIdx > 0, "vision results cards required");
    assert.ok(nearestIdx > 0, "vision nearest store panel required");
    assert.ok(nextIdx > 0, "vision next steps required");
    assert.ok(
      cardsIdx < nearestIdx,
      "matches cards must appear above nearest store"
    );
    assert.ok(
      nearestIdx < nextIdx,
      "nearest store must appear above next steps"
    );
    assert.ok(
      visionBlock.includes(resultsMarker),
      "vision results should use ask-leafy-results anchor"
    );
    assert.match(
      visionBlock,
      /overflow-hidden rounded-2xl border border-emerald-200\/80/
    );
  });

  it("renders sticky section navigation with IntersectionObserver", () => {
    assert.match(pageSource, /AskLeafySectionNav/);
    assert.match(pageSource, /showResults=\{showResultsSection\}/);
    assert.match(pageSource, /showNearby=\{showNearbySection\}/);
    assert.match(sectionNavSource, /IntersectionObserver/);
    assert.match(sectionNavSource, /Question/);
    assert.match(sectionNavSource, /Results/);
    assert.match(sectionNavSource, /Nearby/);
    assert.match(sectionNavSource, /Back to top/);
    assert.match(sectionNavSource, /prefers-reduced-motion/);
    assert.match(sectionNavSource, /safe-area-inset-bottom/);
    assert.match(sectionNavSource, /aria-label="Ask Leafy sections"/);
  });

  it("collapses mobile section nav into a single expandable control", () => {
    assert.match(sectionNavSource, /mobileOpen/);
    assert.match(sectionNavSource, /aria-expanded=\{mobileOpen\}/);
    assert.match(sectionNavSource, /Open section navigation/);
    assert.match(sectionNavSource, /sm:hidden/);
    assert.match(sectionNavSource, /hidden sm:flex/);
    assert.match(sectionNavSource, /safe-area-inset-left/);
    assert.match(sectionNavSource, /Escape/);
    assert.match(sectionNavSource, /motion-reduce:transition-none/);
    // Compact FAB clear of toast / SupportChat band
    assert.match(sectionNavSource, /size-9/);
    assert.match(sectionNavSource, /safe-area-inset-bottom\)\+4\.25rem/);
  });

  it("stages Match photo loading with skeletons and aria-live", () => {
    assert.match(pageSource, /AskLeafyLoadingPanel/);
    assert.match(pageSource, /VISION_PROGRESS_STAGES/);
    assert.match(pageSource, /startVisionProgress/);
    assert.match(pageSource, /loadingSectionRef/);
    assert.match(pageSource, /aria-busy=\{thinking && mode === "vision"\}/);
    assert.match(pageSource, /Loader2/);
    assert.match(pageSource, /Uploading…|visionProgress/);
    const loadingSource = readFileSync(
      join(root, "src/components/recommend/ask-leafy-loading.tsx"),
      "utf8"
    );
    assert.match(loadingSource, /AskLeafyMatchSkeletonCards/);
    assert.match(loadingSource, /aria-live="polite"/);
    assert.match(loadingSource, /aria-busy="true"/);
    assert.match(loadingSource, /min-h-\[20rem\]|min-h-\[22rem\]/);
    assert.match(loadingSource, /Uploading…/);
    assert.match(loadingSource, /Analysing photo…/);
    assert.match(loadingSource, /Finding matches…/);
    assert.match(loadingSource, /VISION_LEAFY_MESSAGES/);
    assert.match(loadingSource, /tucking your photo|eco twins|shapes and materials/i);
    assert.match(loadingSource, /motion-reduce:animate-none/);
  });

  it("shows a dismissible How it works tip near photo upload", () => {
    assert.match(pageSource, /AskLeafyHowItWorks/);
    const howSource = readFileSync(
      join(root, "src/components/recommend/ask-leafy-how-it-works.tsx"),
      "utf8"
    );
    assert.match(howSource, /How it works/);
    assert.match(howSource, /<details/);
    assert.match(howSource, /Match photo/);
    assert.match(howSource, /Grok Vision/);
    // Trimmed so gallery / Google Photos guidance lives in the always-visible hint.
    assert.match(howSource, /Add a clear\s+product photo/);
    assert.doesNotMatch(howSource, /Google Photos/);
    assert.doesNotMatch(howSource, /Snap or\s+choose/);
    const photoIdx = pageSource.indexOf("Product photo");
    const howIdx = pageSource.indexOf("<AskLeafyHowItWorks");
    const matchIdx = pageSource.indexOf('"Match photo"');
    assert.ok(howIdx > photoIdx, "tip should sit with the photo upload");
    assert.ok(howIdx < matchIdx, "tip should appear before Match photo CTA");
  });

  it("clears photo + photo results via Remove photo / Start over", () => {
    assert.match(pageSource, /function clearPhoto/);
    assert.match(pageSource, /function startOver/);
    assert.match(pageSource, /AskLeafyStartOverButton/);
    assert.match(pageSource, /cameraInputRef\.current\.value = ""/);
    assert.match(pageSource, /galleryInputRef\.current\.value = ""/);
    assert.match(pageSource, /Remove photo/);
    assert.match(pageSource, /Start over/);
    assert.match(pageSource, /setVision\(null\)/);
    assert.match(pageSource, /setNearbyStores\(null\)/);
    assert.match(pageSource, /setLocalMatches\(null\)/);
    // Must not clear the typed question in clearPhoto
    const clearFn = pageSource.slice(
      pageSource.indexOf("function clearPhoto"),
      pageSource.indexOf("function onFileChosen")
    );
    assert.doesNotMatch(clearFn, /setQuery\(/);
    assert.match(clearFn, /cameraInputRef\.current\.value = ""/);
    assert.match(clearFn, /galleryInputRef\.current\.value = ""/);
    assert.match(clearFn, /clearAskLeafySession/);
    // Start over clears session-backed results and scrolls to ask
    const startOverFn = pageSource.slice(
      pageSource.indexOf("function startOver"),
      pageSource.indexOf("function onFileChosen")
    );
    assert.match(startOverFn, /clearPhoto\(\)/);
    assert.match(startOverFn, /setResult\(null\)/);
    assert.match(startOverFn, /ask-leafy-ask/);
    // Visible in results header and sticky near Nearby (vision + text)
    assert.match(
      pageSource,
      /sticky top-16[\s\S]*?AskLeafyStartOverButton[\s\S]*?onClick=\{startOver\}/
    );
    assert.ok(
      (pageSource.match(/<AskLeafyStartOverButton/g) || []).length >= 4,
      "Start over should appear in results + nearby for vision and text"
    );
  });

  it("shows an Added to cart toast for match and gift add buttons", () => {
    assert.match(pageSource, /function handleAdd/);
    assert.match(pageSource, /function confirmAdded/);
    assert.match(pageSource, /showSuccess\("Added to cart"/);
    assert.match(pageSource, /accent:\s*"cart"/);
    const handleAddFn = pageSource.slice(
      pageSource.indexOf("function handleAdd"),
      pageSource.indexOf("function fillExampleQuestion")
    );
    assert.match(handleAddFn, /showSuccess\("Added to cart"/);
    assert.match(handleAddFn, /accent:\s*"cart"/);
    const confirmFn = pageSource.slice(
      pageSource.indexOf("function confirmAdded"),
      pageSource.indexOf("function handleVoiceTranscript")
    );
    assert.match(confirmFn, /showSuccess\("Added to cart"/);
  });

  it("shares matches via Web Share API with clipboard fallback", () => {
    assert.match(pageSource, /AskLeafyShareButton/);
    assert.match(pageSource, /parseAskLeafyShareParams/);
    assert.match(pageSource, /hydrateVisionFromShare/);
    assert.match(pageSource, /productIds=\{vision\.productIds\}/);
    assert.match(pageSource, /productNames=\{vision\.picks\.map/);
    assert.match(pageSource, /AskLeafySharePrivacyNote/);
    assert.match(pageSource, /AskLeafySenderNote/);
    assert.match(pageSource, /senderNote/);
    // Sender note sits above the gift/privacy banner on shared pages
    const noteIdx = pageSource.indexOf("<AskLeafySenderNote");
    const privacyIdx = pageSource.indexOf("<AskLeafySharePrivacyNote");
    assert.ok(noteIdx > 0 && privacyIdx > 0);
    assert.ok(noteIdx < privacyIdx, "sender note above privacy/gift banner");
    const shareBtn = readFileSync(
      join(root, "src/components/recommend/ask-leafy-share-button.tsx"),
      "utf8"
    );
    assert.match(shareBtn, /shareOrCopy|navigator\.share/);
    assert.match(shareBtn, /Link copied/);
    assert.match(shareBtn, /Share this match/);
    assert.match(shareBtn, /describeShareResult/);
    assert.match(shareBtn, /Add a note/);
    assert.doesNotMatch(shareBtn, /previewUrl|photoFile|File\b/);
    const senderNoteSrc = readFileSync(
      join(root, "src/components/recommend/ask-leafy-sender-note.tsx"),
      "utf8"
    );
    assert.match(senderNoteSrc, /Note from the sender/);
    assert.doesNotMatch(senderNoteSrc, /dangerouslySetInnerHTML/);
  });

  it("persists photo matches in sessionStorage and shares store cards", () => {
    assert.match(pageSource, /saveAskLeafySession/);
    assert.match(pageSource, /loadAskLeafySession/);
    assert.match(pageSource, /compressAskLeafyPreview/);
    assert.match(pageSource, /askLeafyShare=/);
    const storeCard = readFileSync(
      join(root, "src/components/local/nearby-places-store-card.tsx"),
      "utf8"
    );
    assert.match(storeCard, /StoreShareButton/);
    assert.match(storeCard, /askLeafyShare/);
  });
});

const resultsSource = readFileSync(
  join(root, "src/components/recommend/ask-leafy-result-cards.tsx"),
  "utf8"
);

describe("Ask Leafy results cards", () => {
  it("renders a matches heading and responsive product card grid", () => {
    assert.match(pageSource, /AskLeafyResultCards/);
    assert.match(resultsSource, /Here are some matches/);
    assert.match(resultsSource, /grid grid-cols-1 gap-2\.5 sm:grid-cols-2/);
  });

  it("shows image, name, price, prominent eco/match badges, and actions", () => {
    assert.match(resultsSource, /function ResultCardImage/);
    assert.match(resultsSource, /resolveAskLeafyCardImageUrl/);
    assert.match(resultsSource, /pick\.product\.imageUrl/);
    assert.match(resultsSource, /productId=\{pick\.product\.id\}/);
    assert.match(resultsSource, /priority=\{i < 2\}/);
    assert.match(resultsSource, /pick\.product\.name/);
    assert.match(resultsSource, /pick\.product\.price\.toFixed/);
    assert.match(resultsSource, /formatEcoBadge/);
    assert.match(resultsSource, /formatMatchBadge/);
    assert.match(resultsSource, /@\/lib\/ask-leafy-badges/);
    assert.match(resultsSource, /formatEcoBadge\(pick\.product\.sustainabilityScore\)/);
    assert.match(resultsSource, /formatMatchBadge\(pick\.score\)/);
    assert.match(resultsSource, /BADGE_CLASS/);
    assert.match(resultsSource, /min-w-\[5\.5rem\]/);
    assert.match(resultsSource, /font-bold/);
    const badgesSource = readFileSync(
      join(root, "src/lib/ask-leafy-badges.ts"),
      "utf8"
    );
    assert.match(badgesSource, /Eco —/);
    assert.match(badgesSource, /—% match/);
    assert.match(resultsSource, /\{pick\.reason\}/);
    assert.match(resultsSource, /View details/);
    assert.match(resultsSource, /Add to cart/);
    assert.match(resultsSource, /productDetailsHref/);
    assert.match(resultsSource, /min-h-11/);
    assert.match(
      resultsSource,
      /\/marketplace\?product=\$\{encodeURIComponent\(product\.id\)\}/
    );
  });

  it("shows Gift this guidance on shared-link top matches only", () => {
    assert.match(resultsSource, /showGiftGuidance/);
    assert.match(resultsSource, /ASK_LEAFY_GIFT_GUIDANCE_TOP/);
    assert.match(resultsSource, /Gift this/);
    assert.match(resultsSource, /Add to cart - gift this/);
    assert.match(pageSource, /showGiftGuidance=\{sharedWithoutPhoto\}/);
  });

  it("shows a friendly empty state when there are no match picks", () => {
    assert.match(resultsSource, /EcoEmptyPanel/);
    assert.match(resultsSource, /No twin this time/);
    assert.match(
      resultsSource,
      /Try another photo, or rephrase your question/
    );
    assert.match(resultsSource, /Try again/);
    assert.match(resultsSource, /#ask-leafy-ask/);
  });

  it("formats missing eco/match scores gracefully", async () => {
    const { formatEcoBadge, formatMatchBadge } = await import(
      "@/lib/ask-leafy-badges"
    );
    assert.equal(formatEcoBadge(null), "Eco —");
    assert.equal(formatEcoBadge(undefined), "Eco —");
    assert.equal(formatEcoBadge(Number.NaN), "Eco —");
    assert.equal(formatEcoBadge(82.4), "Eco 82");
    assert.equal(formatMatchBadge(null), "—% match");
    assert.equal(formatMatchBadge(91.2), "91% match");
  });

  it("shows a roomy uploaded-photo preview above results when provided", () => {
    assert.match(resultsSource, /photoPreviewUrl/);
    assert.match(resultsSource, /Your photo/);
    assert.match(resultsSource, /size-12|size-14|size-16/);
    assert.match(pageSource, /photoPreviewUrl=\{previewUrl\}/);
  });

  it("tightens match-card spacing on small screens without changing desktop", () => {
    assert.match(resultsSource, /space-y-2\.5 sm:space-y-4/);
    assert.match(resultsSource, /gap-2\.5 sm:grid-cols-2 sm:gap-4/);
    assert.match(resultsSource, /gap-2 p-3 sm:gap-3 sm:p-5/);
    assert.match(pageSource, /space-y-2\.5 p-2\.5 sm:space-y-5 sm:p-5/);
  });

  it("recommendation catalog falls back to seed products for picks", async () => {
    const { recommendProducts } = await import("@/lib/recommendation-agent");
    const { recommendationCatalog } = await import(
      "@/lib/marketplace-catalog"
    );
    const catalog = recommendationCatalog();
    assert.ok(catalog.length > 0, "seed catalog should be available");
    const out = recommendProducts({
      query: "reusable kitchen alternatives under £40",
      budget: 40,
      limit: 4,
    });
    assert.ok(out.picks.length > 0, "should return product picks");
    for (const pick of out.picks) {
      assert.ok(pick.product.imageUrl, "pick should have an image");
      assert.ok(pick.reason, "pick should include a match reason");
      assert.ok(
        Number.isFinite(pick.product.sustainabilityScore),
        "eco score required"
      );
    }
  });
});
