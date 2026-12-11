import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFlashcardProfileTags, getFlashcardLevel, parseFlashcardProfile, stripFlashcardProfileTags } from "../src/flashcardUtils.js";
import { getGamificationLevel } from "../src/gamificationUtils.js";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const sql = read("supabase/migrations/202607200002_create_flashcards.sql");
const hub = read("src/components/FlashcardsHub.jsx");
const community = read("src/components/CommunityFlashcardActions.jsx");
const assignment = read("src/components/AssignmentFlashcards.jsx");
const confirmDialog = read("src/components/FlashcardConfirmDialog.jsx");
const hubStyles = read("src/components/FlashcardsHub.css");
const appSource = read("src/App.jsx");
const communityHub = read("src/components/CommunityHub.jsx");
const developerMigration = read("supabase/migrations/202607200004_dev_moderator_shared_decks.sql");
const profileSharing = read("src/components/FlashcardProfileSharingControls.jsx");

test("ratings and reports are enforced server-side", () => {
  assert.match(sql, /primary key\(deck_id,user_id\)/i);
  assert.match(sql, /owner_id<>auth\.uid\(\).*Deck cannot be rated/i);
  assert.match(sql, /unique\(deck_id,reporter_id\)/i);
  assert.match(sql, /count\(distinct reporter_id\).*>=3/i);
  assert.match(hub, /FlashcardSharedActions/);
});

test("Flashcards XP has escalating account levels", () => {
  assert.deepEqual(getFlashcardLevel(0), { level: 1, totalXp: 0, levelStartXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpNeeded: 100, progress: 0 });
  assert.equal(getFlashcardLevel(100).level, 2);
  assert.equal(getFlashcardLevel(224).level, 2);
  assert.equal(getFlashcardLevel(225).level, 3);
  assert.equal(getGamificationLevel(225).level, 3);
  assert.match(hub, /className=\{`flash-level-card\$\{xpGuideOpen \? " is-guide-open" : ""\}`\}/);
  assert.match(hub, /Account XP/);
  assert.match(hub, /XP to Level/);
});

test("Flashcards header includes a closed expandable XP guide", () => {
  assert.match(hub, /\[xpGuideOpen, setXpGuideOpen\] = useState\(false\)/);
  assert.match(hub, /How do levels work\?/);
  assert.match(hub, /aria-expanded=\{xpGuideOpen\}/);
  assert.match(hub, /up to 100 XP per day/);
  assert.match(hubStyles, /\.flash-xp-guide-toggle/);
});

test("public Flashcards profiles store level badge and name independently in hidden tags", () => {
  const tags = buildFlashcardProfileTags(["history"], { shareFlashcardLevel: true, shareFlashcardBadge: true, showFlashcardName: false, level: 7, badgeId: "flash-first-session", name: "Private Name" });
  assert.deepEqual(parseFlashcardProfile(tags), { level: 7, badgeId: "flash-first-session", name: "" });
  assert.deepEqual(stripFlashcardProfileTags(tags), ["history"]);
  const named = buildFlashcardProfileTags([], { shareFlashcardLevel: false, showFlashcardName: true, level: 7, name: "Taylor" });
  assert.deepEqual(parseFlashcardProfile(named), { level: null, badgeId: "", name: "Taylor" });
  assert.match(profileSharing, /<option value="current">Current<\/option>/);
  assert.match(profileSharing, /Profile sharing/);
  assert.match(profileSharing, /Share account name/);
  assert.doesNotMatch(profileSharing, /Show my account name separately/);
  assert.match(communityHub, /FlashcardProfileChip/);
  assert.match(communityHub, /FlashcardProfileSharingControls/);
  assert.doesNotMatch(hub, /FlashcardProfileSharingControls/);
});

test("public deck and Community attachment visibility require active shared decks", () => {
  const guard = /visibility='shared'and d\.status='active'/i;
  assert.match(sql, guard);
  assert.match(community, /visibility", "shared"/);
  assert.match(community, /status", "active"/);
});

test("shared decks open a Community-style read-only viewer for every signed-in user", () => {
  assert.match(sql, /flashcard_shared_decks[\s\S]*d\.visibility='shared'and d\.status='active'/i);
  assert.match(sql, /flashcard_get_deck[\s\S]*visibility='shared'and d\.status='active'/i);
  assert.match(hub, /mode === "view"/);
  assert.match(hub, /className="flash-viewer"/);
  assert.match(hub, /viewer\.cards\.map/);
  assert.match(hub, /Shared by a GlowDocket student/);
});

test("the exact developer account can delete any Community post through server authorization", () => {
  assert.match(developerMigration, /lower\(developer\.email\) = 'purplxr@gmail\.com'/i);
  assert.match(developerMigration, /check_user_id = auth\.uid\(\)/i);
  assert.match(developerMigration, /author_id = auth\.uid\(\) or public\.is_community_moderator\(auth\.uid\(\)\)/i);
  assert.match(communityHub, /selected\.author_id === userId \|\| isModerator/);
});

test("Community deletion uses an explicit server-authorized RPC", () => {
  const migration = read("supabase/migrations/202607200007_reliable_community_post_deletion.sql");
  const hub = read("src/components/CommunityHub.jsx");
  assert.match(migration, /security definer/i);
  assert.match(migration, /is_community_moderator\(auth\.uid\(\)\)/i);
  assert.match(migration, /get diagnostics deleted_count = row_count/i);
  assert.match(hub, /rpc\("delete_community_post"/);
  assert.match(hub, /if \(!deleted\) throw new Error/);
  assert.match(hub, /moderate_community_post/);
  assert.match(hub, /new_status: "removed"/);
  assert.match(hub, /row\.status !== "removed"/);
});

test("moderation uses Community moderator authorization", () => {
  assert.match(sql, /is_community_moderator\(auth\.uid\(\)\)/i);
  assert.match(sql, /flashcard_moderation_queue/);
  assert.match(sql, /moderate_flashcard_deck/);
});

test("Flashcards page omits the moderator queue and uses themed confirmations", () => {
  assert.doesNotMatch(hub, /FlashcardModeratorQueue|is_community_moderator/);
  assert.match(confirmDialog, /flash-confirm-dialog/);
  assert.match(confirmDialog, /flash-confirm-actions/);
});

test("Flashcards quietly falls back when the new library RPC is not deployed yet", () => {
  assert.match(hub, /error\?\.code === "PGRST202"/);
  assert.match(hub, /includes\("flashcard_library_decks"\)/);
  assert.match(hub, /c\.rpc\("flashcard_my_decks"/);
});

test("Community conversion is reviewed and only selected cards are saved", () => {
  assert.match(community, /Review Proposed Flashcards/);
  assert.match(community, /filter\(\(x\) => x\.selected\)/);
  assert.match(sql, /attach_deck_to_community_post/);
});

test("assignment links are managed in the deck editor and unlinking preserves decks", () => {
  assert.match(hub, /Linked assignment\s*<select\s+value=\{editor\.linked_assignment_id \|\| ""\}\s+onChange=\{\(e\) => change\("linked_assignment_id", e\.target\.value\)\}/);
  assert.match(hub, /<option value="">None<\/option>/);
  assert.match(assignment, /rpc\("flashcard_assignment_decks", \{\s*target_assignment_id: String\(task\.id\)/);
  assert.match(assignment, /onOpenDeck\(d\.id\)\}>Study Deck/);
  assert.doesNotMatch(assignment, /Link Existing Deck|Create New Deck|Unlink Deck/);

  const unlink = sql.match(/create or replace function public\.unlink_assignment_flashcards\(target_assignment_id text\)[\s\S]*?\$\$([\s\S]*?)\$\$;/i)?.[1];
  assert.ok(unlink, "Expected the assignment unlink function");
  assert.match(unlink, /update public\.flashcard_decks set linked_assignment_id=null where owner_id=auth\.uid\(\)\s*and linked_assignment_id=target_assignment_id/i);
  assert.doesNotMatch(unlink, /\b(delete|truncate|drop)\b/i);
});

test("XP and badges are server controlled and idempotent", () => {
  assert.match(sql, /check\(xp between 1 and 100\)/i);
  assert.match(sql, /unique\(user_id,event_key\)/i);
  assert.match(sql, /greatest\(0,100-coalesce\(sum\(xp\),0\)\)/i);
  assert.match(sql, /primary key\(user_id,badge_id\)/i);
  assert.match(
    sql,
    /duration>=greatest\(10,jsonb_array_length\(reviews\)\*2\)/i,
  );
  assert.doesNotMatch(sql, /client_xp|xp_amount/);
});

test("study remains confidence-based without queues or card due dates", () => {
  assert.match(hub, /Study starred cards/);
  assert.match(hub, /Focus on Do Again\/Hard/);
  assert.match(hub, /Study cards not yet reviewed/);
  assert.doesNotMatch(
    `${sql}\n${hub}`,
    /next_review_at|Study Queue|Study Due Cards/i,
  );
});

test("deck tiles open full personal decks while Study starts study setup", () => {
  assert.match(hub, /className="flash-deck-tile"/);
  assert.match(hub, /openDeck\(d, d\.owner_id === userId \? "edit" : "view"\)/);
  assert.match(hub, /openDeck\(d, "study"\)/);
  assert.match(hub, /Study this deck/);
  assert.match(hub, /onClick=\{\(\) => rate\("Good"\)\}/);
  assert.match(hub, /Continue confidently/);
  assert.match(hub, /const STUDY_ACTIONS = \[\{ label: "Do Again\/Hard", rating: "Hard" \}\]/);
  assert.doesNotMatch(hub, /STUDY_ACTIONS\.map[\s\S]{0,200}Easy/);
  assert.match(hub, /e\.key === "ArrowLeft"/);
  assert.match(hub, /e\.key === "ArrowRight"/);
  assert.match(hub, /flash-card-navigation/);
  assert.match(hub, /study\.index \+ 1.*study\.cards\.length/s);
  assert.match(hubStyles, /\.flash-study \+ \.flash-modal\s*\{\s*background: transparent;/);
});

test("iPhone deck views use mobile layouts instead of desktop panels", () => {
  assert.match(hub, /const mobileDeckView = editor[\s\S]*?: "library";/);
  assert.match(hub, /document\.querySelector\("\.mobile-app-main"\)\?\.scrollTo/);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-editor > header\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-study\s*\{[^}]*height:\s*100dvh;[^}]*overflow-x:\s*clip;/s);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-study > header\s*\{[^}]*flex-direction:\s*column;/s);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-keyboard-hint\s*\{\s*display:\s*none;/s);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-modal > section\s*\{[^}]*height:\s*100dvh;[^}]*max-height:\s*100dvh;[^}]*safe-area-inset-bottom/s);
  assert.match(hubStyles, /@media \(max-width: 650px\)[\s\S]*?\.flash-summary > button\s*\{[^}]*width:\s*100%;/s);
});

test("study progress follows the card and personal decks offer study or edit", () => {
  assert.match(
    hub,
    /className={`flash-card[\s\S]*className="flash-study-progress"/,
  );
  assert.match(hub, /<div className="flash-header-actions">[\s\S]{0,250}Create Deck/);
  assert.doesNotMatch(hub, /\{!isMobile && \(\s*<div className="flash-header-actions">/);
  assert.match(hub, /d\.owner_id === userId && \(/);
  assert.doesNotMatch(hub, /New \{d\.new_count\}|Learning \{d\.learning_count\}|Familiar \{d\.familiar_count\}|Strong \{d\.strong_count\}|\{d\.total_sessions\} sessions/);
  assert.match(hub, /!isMobile && \([\s\S]*Copy to My Decks/);
  assert.match(
    hubStyles,
    /progress[\s\S]*accent-color: var\(--primary-color\)/,
  );
  assert.match(
    hubStyles,
    /progress::-webkit-progress-value[\s\S]*var\(--primary-color\)/,
  );
});

test("mobile Community search starts closed and expands on demand", () => {
  assert.match(communityHub, /useState\(false\)[\s\S]{0,300}mobileSearchOpen|mobileSearchOpen[\s\S]{0,100}useState\(false\)/);
  assert.match(communityHub, /className="community-search-toggle"/);
  assert.match(communityHub, /aria-expanded=\{mobileSearchOpen\}/);
  assert.match(communityHub, /\{\(!isMobile \|\| mobileSearchOpen\) && <div className="community-toolbar"/);
  assert.match(hubStyles, /\.flash-header-actions,[\s\S]{0,100}\.flash-header-actions button[\s\S]{0,50}width: 100%/);
});

test("mobile Flashcards search starts closed and expands on demand", () => {
  assert.match(hub, /mobileSearchOpen, setMobileSearchOpen\] = useState\(false\)/);
  assert.match(hub, /className="flash-search-toggle"/);
  assert.match(hub, /aria-expanded=\{mobileSearchOpen\}/);
  assert.match(hub, /\{\(!isMobile \|\| mobileSearchOpen\) && <div className="flash-toolbar"/);
  assert.match(hubStyles, /\.flash-page\.mobile \.flash-search-toggle\s*\{[^}]*display:\s*grid;/s);
});

test("Full Color Studio exposes Community and Flashcards feature colors", () => {
  assert.match(appSource, /communityAccent[\s\S]*group: "Community"/);
  assert.match(appSource, /flashcardAccent[\s\S]*group: "Flashcards"/);
  assert.match(appSource, /--community-accent-color/);
  assert.match(appSource, /--flashcard-accent-color/);
  assert.match(hubStyles, /--primary-color: var\(--flashcard-accent-color\)/);
  assert.match(appSource, /withThemeFeatureAccents[\s\S]*communityAccent: colors\.primary[\s\S]*flashcardAccent: colors\.primary/);
  assert.match(appSource, /activeBuiltInTheme[\s\S]*communityAccent: featureColors\.communityAccent[\s\S]*flashcardAccent: featureColors\.flashcardAccent/);
  assert.match(appSource, /key === "primary"[\s\S]*customColors\.communityAccent = value;[\s\S]*customColors\.flashcardAccent = value;/);
});

test("every Flashcard reward has distinct emblem artwork and a mastery animation", () => {
  const emblems = read("src/components/AchievementEmblem.jsx");
  const css = read("src/App.css");
  const gamification = read("src/gamificationUtils.js");
  const ids = [...gamification.matchAll(/id: "(flash-[^"]+)"/g)].map((match) => match[1]).slice(0, 12);
  assert.equal(new Set(ids).size, 12);
  for (const id of ids) {
    assert.match(emblems, new RegExp(`case "${id}"`));
    assert.match(css, new RegExp(`\\.badge-${id}\\.is-mastery-animated`));
  }
});

test("Flashcards includes no uploads, paid AI, or service-role secret", () => {
  const all = `${sql}\n${hub}\n${community}\n${assignment}`;
  assert.doesNotMatch(
    all,
    /storage\.buckets|service.role|openai|anthropic|file upload/i,
  );
});

test("card edits preserve IDs and progress instead of replacing all cards", () => {
  assert.match(sql, /on conflict\(id\)do update/i);
  assert.doesNotMatch(
    sql,
    /delete from public\.flashcards where deck_id=did;end if/i,
  );
});
