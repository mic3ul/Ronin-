import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker, { buildMusicKeyboardRows, duplicateFingerprint, extractMusicQuery, finishWhisperDraft, formatModerationFailureMessage, formatReportMessage, getProfileLevel, handleCallback, handleMessage, handlePrivateWhisper, isConfiguredGroup, isDrugSpam, isMusicSearchCommand, isRepeatedMessage, normalizeCommandToken, normalizeMusicTracks, normalizeMusicSearchQuery, parseMusicCatalogUploadCaption, isMusicCatalogAdmin, mergeMusicTracks, formatMusicDuration, processUpdate, safeEqual, WHISPER_HELP_TEXT } from "../src/index.js";
test("the configured group allowlist fails closed for empty or malformed settings", () => {
  assert.equal(isConfiguredGroup({ MAIN_GROUP_IDS: "[-100123, 42]" }, -100123), true);
  assert.equal(isConfiguredGroup({ MAIN_GROUP_IDS: "[]" }, -100123), false);
  assert.equal(isConfiguredGroup({ MAIN_GROUP_IDS: "not-json" }, -100123), false);
});
test("group allowlist rejects coercible non-integer IDs and invalid chat IDs", () => {
  const env = {
    MAIN_GROUP_IDS: '[null, true, false, "", " ", "-100123", "-100123.0", 1.5, 9007199254740992]',
  };

  assert.equal(isConfiguredGroup(env, -100123), true);
  assert.equal(isConfiguredGroup(env, "-100123"), true);

  for (const invalidChatId of [null, true, "", " ", "-100123.0", " -100123", 1.5, 9007199254740992]) {
    assert.equal(isConfiguredGroup(env, invalidChatId), false);
  }

  assert.equal(isConfiguredGroup(env, 0), false);
  assert.equal(isConfiguredGroup(env, 1), false);
});
test("final D1 migration removes duplicate indexes recreated by game migrations", async () => {
  const sql = await readFile(
    new URL("../migrations/0009_duplicate_index_cleanup_after_social_games.sql", import.meta.url),
    "utf8",
  );

  assert.match(sql, /DROP INDEX IF EXISTS idx_duplicate_messages_created;/);
  assert.match(sql, /DROP INDEX IF EXISTS idx_duplicate_messages_created_at;/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_duplicate_messages_chat_time/);
});

test("unlisted group messages and bot joins cannot activate moderation", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind() { return this; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  const env = { DB, MAIN_GROUP_IDS: "[]", TELEGRAM_BOT_TOKEN: "unused" };
  const chat = { id: -100123, type: "supergroup", title: "Unlisted group" };

  await handleMessage(env, {
    chat,
    from: { id: 77 },
    new_chat_members: [{ id: 999 }],
    text: "hello",
  });
  assert.equal(statements.length, 0);

  await processUpdate({
    my_chat_member: {
      chat,
      old_chat_member: { status: "left" },
      new_chat_member: { status: "administrator" },
    },
  }, env);

  assert.equal(statements.length, 1);
  assert.match(statements[0], /UPDATE allowed_groups SET active=0/);
  assert.doesNotMatch(statements[0], /INSERT INTO allowed_groups/);
});

test("command normalization strips Telegram bot mentions without losing command prefixes", () => {
  assert.equal(normalizeCommandToken("/help@RoninBot"), "/help");
  assert.equal(normalizeCommandToken("!mute@RoninBot"), "!mute");
  assert.equal(normalizeCommandToken("/مساعدة@RoninBot"), "/مساعدة");
  assert.equal(normalizeCommandToken("/help"), "/help");
});

test("music search normalizes a title-only query without requiring an artist", () => {
  assert.equal(normalizeMusicSearchQuery("  Thunder  "), "Thunder");
  assert.equal(normalizeMusicSearchQuery("  Thunder\u200B   "), "Thunder");
  assert.equal(normalizeMusicSearchQuery("  Army\u00A0Dreamers  "), "Army Dreamers");
});

test("music catalog uploads require explicit rights confirmation and source/license URLs", () => {
  const metadata = parseMusicCatalogUploadCaption(
    "/catalog_add Track | Artist | https://example.com/source | CC BY 4.0 | https://creativecommons.org/licenses/by/4.0/ | CONFIRM RIGHTS"
  );
  assert.equal(metadata.title, "Track");
  assert.equal(metadata.licenseLabel, "CC BY 4.0");
  assert.equal(parseMusicCatalogUploadCaption(
    "/catalog_add Track | Artist | http://example.com/source | CC BY | https://example.com/license | CONFIRM RIGHTS"
  ), null);
  assert.equal(parseMusicCatalogUploadCaption(
    "/catalog_add Track | Artist | https://example.com/source | CC BY | https://example.com/license | NO"
  ), null);
});

test("music catalog admin allowlist supports CSV and JSON IDs", () => {
  assert.equal(isMusicCatalogAdmin({ MUSIC_CATALOG_ADMIN_IDS: "123, 456" }, 123), true);
  assert.equal(isMusicCatalogAdmin({ MUSIC_CATALOG_ADMIN_IDS: "[123,456]" }, 456), true);
  assert.equal(isMusicCatalogAdmin({ MUSIC_CATALOG_ADMIN_IDS: "123,456" }, 789), false);
  assert.equal(isMusicCatalogAdmin({}, 123), false);
});

test("music search uses dedicated aliases and does not shadow YouTube commands", () => {
  assert.equal(isMusicSearchCommand("/music"), true);
  assert.equal(isMusicSearchCommand("/موسيقى"), true);
  assert.equal(isMusicSearchCommand("/yt"), false);
  assert.equal(isMusicSearchCommand("/يوت"), true);
  assert.equal(extractMusicQuery("/music Song title"), "Song title");
  assert.equal(extractMusicQuery("/موسيقى أغنية عربية"), "أغنية عربية");
  assert.equal(extractMusicQuery("/music@RoninBot Radiohead"), "Radiohead");
  assert.equal(extractMusicQuery("/موسيقى", "/موسيقى"), "");
  assert.equal(extractMusicQuery("/يوت", "/يوت"), "");
  assert.equal(extractMusicQuery("/yt Drake"), "/yt Drake");
  assert.equal(extractMusicQuery("/يوت أغنية عربية"), "أغنية عربية");
});

test("moderation failure messages escape HTML and use a real line break", () => {
  const message = formatModerationFailureMessage(new Error("<denied>"));
  assert.ok(message.includes("&lt;denied&gt;"));
  assert.equal(message.split("\n").length, 2);
  assert.equal(message.includes("\\n"), false);
});

test("whisper help describes the private composer and recipient-only reveal flow", () => {
  assert.ok(WHISPER_HELP_TEXT.includes("فتح المحرر"));
  assert.ok(WHISPER_HELP_TEXT.includes("المستلم قد بدأ البوت"));
  assert.ok(WHISPER_HELP_TEXT.includes("لا تكتب محتوى الهمسة بعد الأمر داخل المجموعة"));
  assert.ok(WHISPER_HELP_TEXT.includes("لا يظهر محتوى الهمسة في المجموعة"));
  assert.equal(WHISPER_HELP_TEXT.includes("سيحذف رونين رسالة الأمر من المجموعة ويرسل النص إلى الخاص"), false);
  assert.equal(WHISPER_HELP_TEXT.includes("همسة النص الذي تريد إرساله"), false);
});


test("Arabic report summaries escape untrusted group, member, and message text", () => {
  const report = formatReportMessage(
    { id: -100123, title: '<مجموعة & "خاصة">' },
    { id: 42, first_name: "<عضو>" },
    { id: 77 },
    '<script>alert("x")</script> & text',
  );

  assert.ok(report.includes("<b>بلاغ جديد</b>"));
  assert.match(report, /&lt;مجموعة &amp; &quot;خاصة&quot;&gt;/);
  assert.match(report, /&lt;عضو&gt;/);
  assert.ok(report.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; text"));
  assert.doesNotMatch(report, /<script>/);
});

test("webhook secret comparison rejects wrong values", () => {
  assert.equal(safeEqual("secret_123", "secret_123"), true);
  assert.equal(safeEqual("secret_123", "secret_124"), false);
  assert.equal(safeEqual("short", "longer"), false);
});

test("short drug-shop bait is recognized without flagging normal prose", () => {
  assert.equal(isDrugSpam("на пробу"), true);
  assert.equal(isDrugSpam("2 г"), true);
  assert.equal(isDrugSpam("2.5 gr"), true);
  assert.equal(isDrugSpam("проба 3 грамма"), false);
  assert.equal(isDrugSpam("Это обычное сообщение о пробе продукта для лаборатории"), false);
  assert.equal(isDrugSpam(""), false);
});

test("health endpoint is public and reports native runtime", async () => {
  const response = await worker.fetch(new Request("https://ronin.test/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    service: "ronin-cloudflare-bot",
    status: "ok",
    runtime: "workers+d1",
  });
});

test("webhook rejects missing or invalid secret before touching D1", async () => {
  const request = new Request("https://ronin.test/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ update_id: 1 }),
  });
  const response = await worker.fetch(request, { DB: {}, TELEGRAM_BOT_TOKEN: "test" });
  assert.equal(response.status, 401);
});

test("profile levels advance at deterministic reputation thresholds", () => {
  assert.deepEqual(getProfileLevel(0), { level: 1, currentXp: 0, nextLevelXp: 50, remainingXp: 50 });
  assert.equal(getProfileLevel(49).level, 1);
  assert.equal(getProfileLevel(50).level, 2);
  assert.equal(getProfileLevel(199).level, 2);
  assert.equal(getProfileLevel(200).level, 3);
  assert.equal(getProfileLevel(-20).level, 1);
});

test("webhook setup endpoint rejects unauthenticated requests", async () => {
  const request = new Request("https://ronin.test/telegram/setup", { method: "POST" });
  const response = await worker.fetch(request, { TELEGRAM_WEBHOOK_SECRET: "expected-secret", TELEGRAM_BOT_TOKEN: "test" });
  assert.equal(response.status, 401);
});

test("webhook setup endpoint requires a configured bot token", async () => {
  const request = new Request("https://ronin.test/telegram/setup", {
    method: "POST",
    headers: { "X-Ronin-Setup-Key": "expected-secret" }
  });
  const response = await worker.fetch(request, { TELEGRAM_WEBHOOK_SECRET: "expected-secret" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "bot_token_not_configured" });
});

test("Apple music results use normalized fields and valid callback identifiers", () => {
  const tracks = normalizeMusicTracks({ results: [{
    trackId: 123456,
    trackName: "Song title",
    artistName: "Artist name",
    previewUrl: "https://audio.example/preview",
    trackViewUrl: "https://music.apple.com/song/123456",
  }] }, "apple");

  assert.deepEqual(tracks, [{
    id: "123456",
    provider: "apple",
    title: "Song title",
    artist: "Artist name",
    preview: "https://audio.example/preview",
    duration: null,
    page: "https://music.apple.com/song/123456",
  }]);
  assert.deepEqual(buildMusicKeyboardRows(tracks, "apple"), [[{
    text: " Song title — Artist name",
    callback_data: "music:123456",
  }]]);
});

test("Deezer music results use normalized fields and Deezer callback identifiers", () => {
  const tracks = normalizeMusicTracks({ data: [{
    id: 789,
    title: "Another song",
    artist: { name: "Another artist" },
    preview: "https://audio.example/deezer-preview",
    link: "https://www.deezer.com/track/789",
  }] }, "deezer");

  assert.deepEqual(buildMusicKeyboardRows(tracks, "deezer"), [[{
    text: "🎧 Another song — Another artist",
    callback_data: "deezer:789",
  }]]);
});

function createFakeReportDb({ failFinalization = false } = {}) {
  let finalizationAttempts = 0;
  const report = {
    report_chat_id: -200,
    report_message_id: 900,
    source_chat_id: -100,
    source_message_id: 55,
    reported_user_id: 42,
    status: "open",
  };
  return {
    report,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (sql.includes("SET status = 'dismissed'")) {
                const matches = report.status === "open"
                  && report.report_chat_id === values[0]
                  && report.report_message_id === values[1];
                if (matches) report.status = "dismissed";
                return { meta: { changes: matches ? 1 : 0 } };
              }
              if (sql.includes("SET status = 'processing'")) {
                const matches = report.status === "open"
                  && report.report_chat_id === values[0]
                  && report.report_message_id === values[1]
                  && report.source_chat_id === values[2]
                  && report.source_message_id === values[3]
                  && report.reported_user_id === values[4];
                if (matches) report.status = "processing";
                return { meta: { changes: matches ? 1 : 0 } };
              }
              if (sql.includes("SET status = 'open'")) {
                if (report.status === "processing") report.status = "open";
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status = ?")) {
                const matches = report.status === "processing"
                  && report.report_chat_id === values[1]
                  && report.report_message_id === values[2];
                if (matches && failFinalization && finalizationAttempts++ === 0) {
                  throw new Error("simulated D1 report finalization failure");
                }
                if (matches) report.status = values[0];
                return { meta: { changes: matches ? 1 : 0 } };
              }
              throw new Error("Unexpected report-test SQL: " + sql);
            },
          };
        },
      };
    },
  };
}

function mockTelegramApi(t, { memberStatus = "administrator", results = {} } = {}) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const method = String(url).split("/").pop();
    const payload = JSON.parse(options.body || "{}");
    calls.push({ method, payload });
    const result = method === "getChatMember" ? { status: memberStatus } : (results[method] ?? true);
    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  return calls;
}

test("configured bot membership activates only the allowlisted group", async (t) => {
  const calls = mockTelegramApi(t);
  const statements = [];
  const DB = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind() { return this; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  const chat = { id: -100123, type: "supergroup", title: "Allowed group" };

  await processUpdate({
    my_chat_member: {
      chat,
      old_chat_member: { status: "left" },
      new_chat_member: { status: "administrator" },
    },
  }, { DB, MAIN_GROUP_IDS: "[-100123]", TELEGRAM_BOT_TOKEN: "test-token" });

  assert.equal(statements.length, 1);
  assert.match(statements[0], /INSERT INTO allowed_groups/);
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.chat_id === -100123
    && call.payload.text.includes("رونين وصل للمجموعة")));
});

test("high reputation in another group does not bypass this group's link threshold", async (t) => {
  const calls = mockTelegramApi(t, { memberStatus: "member" });
  const statements = [];
  let globalReputation = 120;
  let groupReputation = 0;
  let spamViolations = 0;
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          statements.push({ sql, values });
          if (sql.includes("FROM members WHERE user_id = ?")) {
            return {
              user_id: 77,
              message_count: 120,
              reputation_points: globalReputation,
              profanity_violations: 0,
              spam_violations: spamViolations,
            };
          }
          if (sql.includes("FROM group_members WHERE chat_id = ? AND user_id = ?")) {
            return {
              chat_id: -100123,
              user_id: 77,
              message_count: 0,
              reputation_points: groupReputation,
            };
          }
          if (sql.includes("FROM allowed_groups WHERE chat_id=? AND active=1")) {
            return { chat_id: -100123 };
          }
          if (sql.includes("FROM group_roles WHERE chat_id=? AND user_id=?")) return null;
          throw new Error("Unexpected group reputation test query: " + sql);
        },
        async run() {
          statements.push({ sql, values });
          if (sql.startsWith("UPDATE members SET spam_violations")) {
            spamViolations += 1;
            globalReputation -= 10;
          }
          if (sql.startsWith("UPDATE group_members SET reputation_points=MAX")) {
            groupReputation -= 10;
          }
          return { meta: { changes: 1 } };
        },
      };
    },
  };
  const chat = { id: -100123, type: "supergroup", title: "Second group" };

  await handleMessage({
    DB,
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat,
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 55,
    text: "Please check https://example.com",
    entities: [],
  });

  assert.ok(calls.some((call) => call.method === "deleteMessage"
    && call.payload.chat_id === -100123
    && call.payload.message_id === 55));
  assert.ok(statements.some(({ sql }) => sql.includes("FROM group_members WHERE chat_id = ? AND user_id = ?")));
  assert.equal(groupReputation, -10);
  assert.equal(spamViolations, 1);
});

test("newcomer burst detection uses this group's reputation, not account-wide reputation", async (t) => {
  mockTelegramApi(t);
  const statements = [];
  let globalReputation = -20;
  let groupReputation = 100;
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          statements.push({ sql, values });
          if (sql.includes("FROM members WHERE user_id = ?")) {
            return {
              user_id: 88,
              message_count: 10,
              reputation_points: globalReputation,
              profanity_violations: 0,
              spam_violations: 0,
            };
          }
          if (sql.includes("FROM group_members WHERE chat_id = ? AND user_id = ?")) {
            return {
              chat_id: -100456,
              user_id: 88,
              message_count: 10,
              reputation_points: groupReputation,
            };
          }
          if (sql.includes("FROM allowed_groups WHERE chat_id=? AND active=1")) return { chat_id: -100456 };
          if (sql.includes("FROM group_roles WHERE chat_id=? AND user_id=?")) return null;
          throw new Error("Unexpected burst reputation test query: " + sql);
        },
        async run() {
          statements.push({ sql, values });
          if (sql.startsWith("UPDATE members SET message_count")) globalReputation += 1;
          if (sql.startsWith("UPDATE group_members SET message_count")) groupReputation += 1;
          return { meta: { changes: 1 } };
        },
      };
    },
  };

  await handleMessage({
    DB,
    MAIN_GROUP_IDS: "[-100456]",
    TELEGRAM_BOT_TOKEN: "test-token",
    BURST_ENABLED: "true",
    BURST_REP_THRESHOLD: "10",
  }, {
    chat: { id: -100456, type: "supergroup", title: "First group" },
    from: { id: 88, first_name: "Member", is_bot: false },
    message_id: 57,
    text: "A normal group message",
    entities: [],
  });

  assert.equal(groupReputation, 101);
  assert.equal(statements.some(({ sql }) => sql.includes("newcomer_events")), false);
});

function reportCallback(data = "report_del|-100|55|42") {
  return {
    id: "report-callback",
    data,
    from: { id: 77 },
    message: { chat: { id: -200 }, message_id: 900 },
  };
}

test("report moderation is admin-only, bound to stored data, and single-use", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeReportDb();
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback());

  assert.equal(DB.report.status, "resolved");
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback());
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
});

test("non-admin report callbacks cannot change state or delete messages", async (t) => {
  const calls = mockTelegramApi(t, { memberStatus: "member" });
  const DB = createFakeReportDb();
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback());

  assert.equal(DB.report.status, "open");
  assert.equal(calls.some((call) => call.method === "deleteMessage"), false);
});

test("report callback rejects source-message data that differs from the stored report", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeReportDb();
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback("report_ban|-101|55|42"));

  assert.equal(DB.report.status, "open");
  assert.equal(calls.some((call) => call.method === "banChatMember"), false);
  assert.equal(calls.some((call) => call.method === "deleteMessage"), false);
});

test("failed report deletion leaves the report open for a safe retry", async (t) => {
  const calls = mockTelegramApi(t, { results: { deleteMessage: false } });
  const DB = createFakeReportDb();
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback());

  assert.equal(DB.report.status, "open");
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
});

test("a confirmed report deletion is not repeated when D1 finalization fails", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeReportDb({ failFinalization: true });
  const callback = reportCallback();

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);

  assert.equal(DB.report.status, "resolved");
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
  assert.ok(calls.some((call) => call.method === "answerCallbackQuery"
    && call.payload.text.includes("لن نكرر الحذف")));

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
});

test("a confirmed report ban is not repeated when message deletion fails", async (t) => {
  const calls = mockTelegramApi(t, { results: { deleteMessage: false } });
  const DB = createFakeReportDb();
  const callback = reportCallback("report_ban|-100|55|42");

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);

  assert.equal(DB.report.status, "banned");
  assert.equal(calls.filter((call) => call.method === "banChatMember").length, 1);
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
  assert.ok(calls.some((call) => call.method === "answerCallbackQuery"
    && call.payload.text.includes("لن نكرر الحظر")));

  // A second click must not issue the already-confirmed ban again.
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);
  assert.equal(calls.filter((call) => call.method === "banChatMember").length, 1);
});

test("a confirmed report ban and deletion are not repeated when D1 finalization fails", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeReportDb({ failFinalization: true });
  const callback = reportCallback("report_ban|-100|55|42");

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);

  assert.equal(DB.report.status, "banned");
  assert.equal(calls.filter((call) => call.method === "banChatMember").length, 1);
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
  assert.ok(calls.some((call) => call.method === "answerCallbackQuery"
    && call.payload.text.includes("تم حظر العضو وحذف الرسالة، لكن تعذر حفظ حالة البلاغ")));

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, callback);
  assert.equal(calls.filter((call) => call.method === "banChatMember").length, 1);
  assert.equal(calls.filter((call) => call.method === "deleteMessage").length, 1);
});

test("report dismissal is stored and cannot be repeated", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeReportDb();
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback("report_dismiss"));
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, reportCallback("report_dismiss"));

  assert.equal(DB.report.status, "dismissed");
  assert.equal(calls.filter((call) => call.method === "answerCallbackQuery").length, 2);
});


test("duplicate fingerprints normalize Arabic text and prefer media identity over captions", async () => {
  const plain = await duplicateFingerprint({ text: "السلام" });
  assert.equal(await duplicateFingerprint({ text: "السَّلَامُ" }), plain);
  assert.equal(await duplicateFingerprint({ text: "الســلام" }), plain);

  const photoA = await duplicateFingerprint({
    photo: [{ file_unique_id: "small-id" }, { file_unique_id: "large-id" }],
    caption: "first caption",
  });
  const photoB = await duplicateFingerprint({
    photo: [{ file_unique_id: "small-id" }, { file_unique_id: "large-id" }],
    caption: "different caption",
  });
  assert.equal(photoA, photoB);
});

test("duplicate media fingerprint falls back to file_id when file_unique_id is absent", async () => {
  const first = await duplicateFingerprint({
    document: { file_id: "legacy-file-id" },
    caption: "first caption",
  });
  const second = await duplicateFingerprint({
    document: { file_id: "legacy-file-id" },
    caption: "different caption",
  });
  assert.equal(first, second);
});

test("duplicate fingerprints ignore slash and bang commands", async () => {
  assert.equal(await duplicateFingerprint({ text: "/help" }), null);
  assert.equal(await duplicateFingerprint({ text: "!help" }), null);
  assert.equal(
    await duplicateFingerprint({ text: "  ordinary   repeated text " }),
    await duplicateFingerprint({ text: "ordinary repeated text" }),
  );
});

function createDuplicateDb() {
  const entries = new Map();
  return {
    entries,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (sql.startsWith("DELETE FROM duplicate_messages")) return { meta: { changes: 0 } };
              if (sql.startsWith("INSERT INTO duplicate_messages")) {
                const [chatId, fingerprint, messageId] = values;
                const key = String(chatId) + ":" + fingerprint;
                if (entries.has(key)) return { meta: { changes: 0 } };
                entries.set(key, { messageId });
                return { meta: { changes: 1 } };
              }
              throw new Error("Unexpected duplicate-test SQL: " + sql);
            },
          };
        },
      };
    },
  };
}

test("duplicate detection atomically rejects concurrent repeats and isolates groups", async () => {
  const DB = createDuplicateDb();
  const env = { DB };
  const message = { chat: { id: -1001 }, message_id: 10, text: "same message" };
  const results = await Promise.all([
    isRepeatedMessage(env, message),
    isRepeatedMessage(env, { ...message, message_id: 11 }),
  ]);

  assert.deepEqual(results.slice().sort(), [false, true]);
  assert.equal(await isRepeatedMessage(env, {
    ...message,
    chat: { id: -1002 },
    message_id: 12,
  }), false);
  assert.equal(await isRepeatedMessage(env, { ...message, message_id: 13 }), true);
});

test("duplicate detection ignores messages without valid identifiers or content", async () => {
  const DB = createDuplicateDb();
  assert.equal(await isRepeatedMessage({ DB }, { chat: { id: -1001 }, text: "hello" }), false);
  assert.equal(await isRepeatedMessage({ DB }, { chat: { id: -1001 }, message_id: 1 }), false);
  assert.equal(DB.entries.size, 0);
});


function createFakeWhisperDb(initialWhisper = null) {
  let whisper = initialWhisper ? { ...initialWhisper } : null;
  let draftStatus = "composing";
  const nextId = initialWhisper?.id || 42;
  return {
    get whisper() { return whisper ? { ...whisper } : null; },
    get draftStatus() { return draftStatus; },
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("SELECT * FROM whispers WHERE id=?")) {
            return whisper && Number(whisper.id) === Number(values[0]) ? { ...whisper } : null;
          }
          throw new Error("Unexpected whisper-test SELECT: " + sql);
        },
        async run() {
          if (sql.includes("INSERT INTO whispers")) {
            whisper = {
              id: nextId,
              sender_user_id: values[0],
              recipient_user_id: values[1],
              body: values[2],
              status: "pending",
              opened_at: null,
            };
            return { meta: { last_row_id: nextId, changes: 1 } };
          }
          if (sql.includes("UPDATE whispers SET status='opening'")) {
            const matches = whisper && Number(whisper.id) === Number(values[0]) && whisper.status === "pending";
            if (matches) whisper.status = "opening";
            return { meta: { changes: matches ? 1 : 0 } };
          }
          if (sql.includes("UPDATE whispers SET status='opened'")) {
            const matches = whisper && Number(whisper.id) === Number(values[0]) && whisper.status === "opening";
            if (matches) { whisper.status = "opened"; whisper.opened_at = "2026-11-09 12:00:00"; }
            return { meta: { changes: matches ? 1 : 0 } };
          }
          if (sql.includes("UPDATE whispers SET status='pending'")) {
            const matches = whisper && Number(whisper.id) === Number(values[0]) && whisper.status === "opening";
            if (matches) whisper.status = "pending";
            return { meta: { changes: matches ? 1 : 0 } };
          }
          if (sql.includes("UPDATE whispers SET status='failed'")) {
            if (whisper && Number(whisper.id) === Number(values[0])) whisper.status = "failed";
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE whisper_drafts SET status='sending'")) {
            const matches = draftStatus === "composing";
            if (matches) draftStatus = "sending";
            return { meta: { changes: matches ? 1 : 0 } };
          }
          if (sql.includes("UPDATE whisper_drafts SET status='composing'")) {
            const matches = draftStatus === "sending";
            if (matches) draftStatus = "composing";
            return { meta: { changes: matches ? 1 : 0 } };
          }
          if (sql.includes("UPDATE whisper_drafts SET status='sent'")) {
            if (draftStatus === "sending") draftStatus = "sent";
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE whisper_drafts SET status='failed'")) {
            draftStatus = "failed";
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected whisper-test SQL: " + sql);
        },
      };
    },
  };
}

function whisperOpenCallback({ id = 42, actorId = 200, chatId = -100123 } = {}) {
  return {
    id: "whisper-open-callback",
    data: "whisper_open:" + id,
    from: { id: actorId, first_name: "المستلم" },
    message: { chat: { id: chatId }, message_id: 0, ephemeral_message_id: 12 },
  };
}

test("private /start deep links activate only the matching sender's whisper composer", async (t) => {
  const calls = mockTelegramApi(t);
  const token = "a".repeat(24);
  let draftStatus = "choosing";
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          assert.ok(sql.includes("FROM whisper_drafts"));
          assert.equal(values[0], token);
          assert.equal(values[1], 100);
          return { token, sender_user_id: 100, status: "choosing" };
        },
        async run() {
          assert.ok(sql.includes("UPDATE whisper_drafts SET status='composing'"));
          draftStatus = "composing";
          return { meta: { changes: 1 } };
        },
      };
    },
  };

  await handlePrivateWhisper(
    { DB, TELEGRAM_BOT_TOKEN: "test-token" },
    { from: { id: 100 }, chat: { id: 100 }, text: "/start w_" + token },
  );

  assert.equal(draftStatus, "composing");
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.text.includes("أرسل نص الهمسة")));
});

test("a different sender cannot activate another user's whisper deep link", async (t) => {
  const calls = mockTelegramApi(t);
  const token = "b".repeat(24);
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          assert.ok(sql.includes("sender_user_id=?"));
          assert.ok(sql.includes("expires_at>CURRENT_TIMESTAMP"));
          assert.equal(values[0], token);
          assert.equal(values[1], 999);
          return null;
        },
        async run() {
          throw new Error("An unauthorized deep link must not change draft state");
        },
      };
    },
  };

  await handlePrivateWhisper(
    { DB, TELEGRAM_BOT_TOKEN: "test-token" },
    { from: { id: 999 }, chat: { id: 999 }, text: "/start w_" + token },
  );

  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.text.includes("انتهت صلاحية محرر الهمسة")));
  assert.equal(calls.some((call) => call.method === "sendMessage"
    && call.payload.text.includes("أرسل نص الهمسة")), false);
});

test("finishing a whisper sends only an ephemeral open prompt and keeps content pending", async (t) => {
  const calls = mockTelegramApi(t, { results: { getMe: { id: 999, username: "ronin_bot" } } });
  const DB = createFakeWhisperDb();
  await finishWhisperDraft(
    { DB, TELEGRAM_BOT_TOKEN: "test-token" },
    { token: "draft-token", chat_id: -100123, sender_user_id: 100, recipient_user_id: 200, mode: "text" },
    { from: { id: 100 }, chat: { id: 100 }, text: "محتوى سري لا يظهر قبل الفتح" },
  );

  const prompt = calls.find((call) => call.method === "sendMessage" && call.payload.ephemeral_message_parameters);
  assert.ok(prompt);
  assert.ok(prompt.payload.text.includes("\nاضغط"));
  assert.equal(prompt.payload.text.includes("\\nاضغط"), false);
  assert.equal(prompt.payload.ephemeral_message_parameters.receiver_user_id, 200);
  assert.equal(prompt.payload.text.includes("محتوى سري"), false);
  assert.equal(prompt.payload.reply_markup.inline_keyboard[0][0].callback_data, "whisper_open:42");
  assert.equal(DB.whisper.status, "pending");
  assert.ok(DB.whisper.body.includes('"version":1'));
});

test("a composing whisper draft can be claimed only once under concurrent private updates", async (t) => {
  const calls = mockTelegramApi(t, { results: { getMe: { id: 999, username: "ronin_bot" } } });
  const DB = createFakeWhisperDb();
  const env = { DB, TELEGRAM_BOT_TOKEN: "test-token" };
  const draft = { token: "draft-token", chat_id: -100123, sender_user_id: 100, recipient_user_id: 200, mode: "text" };
  const message = { from: { id: 100 }, chat: { id: 100 }, text: "رسالة واحدة فقط" };

  await Promise.all([
    finishWhisperDraft(env, draft, message),
    finishWhisperDraft(env, draft, message),
  ]);

  const prompts = calls.filter((call) => call.method === "sendMessage"
    && call.payload.text?.includes("وصلتك همسة خاصة"));
  assert.equal(prompts.length, 1);
  assert.equal(DB.draftStatus, "sent");
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.text?.includes("سبق استخدامه")));
});

test("failed whisper notification closes the draft instead of allowing duplicate retries", async (t) => {
  const calls = mockTelegramApi(t, { results: { getMe: { id: 999, username: "ronin_bot" } } });
  const normalFetch = globalThis.fetch;
  let failPrompt = true;
  globalThis.fetch = async (url, options = {}) => {
    const method = String(url).split("/").pop();
    const payload = JSON.parse(options.body || "{}");
    if (method === "sendMessage" && payload.ephemeral_message_parameters && failPrompt) {
      failPrompt = false;
      calls.push({ method, payload });
      return new Response(JSON.stringify({ ok: false, description: "simulated delivery failure" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return normalFetch(url, options);
  };
  const DB = createFakeWhisperDb();
  await finishWhisperDraft(
    { DB, TELEGRAM_BOT_TOKEN: "test-token" },
    { token: "draft-token", chat_id: -100123, sender_user_id: 100, recipient_user_id: 200, mode: "text" },
    { from: { id: 100 }, chat: { id: 100 }, text: "رسالة اختبار" },
  );

  assert.equal(DB.draftStatus, "failed");
  assert.equal(DB.whisper.status, "failed");
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.text?.includes("ابدأ همسة جديدة")));
});

test("overlapping composing drafts are cancelled instead of choosing the newest recipient", async (t) => {
  const calls = mockTelegramApi(t);
  const drafts = [
    { token: "draft-one", sender_user_id: 100, recipient_user_id: 200, status: "composing" },
    { token: "draft-two", sender_user_id: 100, recipient_user_id: 300, status: "composing" },
  ];
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async all() {
          if (sql.includes("FROM whisper_drafts") && sql.includes("LIMIT 2")) {
            return { results: drafts.filter((draft) => draft.sender_user_id === values[0]).slice(0, 2) };
          }
          throw new Error("Unexpected private-whisper test query: " + sql);
        },
        async run() {
          if (sql.includes("UPDATE whisper_drafts SET status='failed'")) {
            for (const draft of drafts) {
              if (draft.sender_user_id === values[0] && draft.status === "composing") draft.status = "failed";
            }
            return { meta: { changes: 2 } };
          }
          throw new Error("Unexpected private-whisper test update: " + sql);
        },
      };
    },
  };

  await handlePrivateWhisper(
    { DB, TELEGRAM_BOT_TOKEN: "test-token" },
    { from: { id: 100 }, chat: { id: 100 }, text: "لا ترسلها لأي مستلم" },
  );

  assert.deepEqual(drafts.map((draft) => draft.status), ["failed", "failed"]);
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.text?.includes("أكثر من محرر همسة مفتوح")));
});

test("opening a text whisper reveals it ephemerally and notifies the sender", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: JSON.stringify({ version: 1, text: "رسالة لا يراها إلا المستلم", media: null }),
    status: "pending",
  });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback());

  const delivery = calls.find((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.callback_query_id === "whisper-open-callback");
  assert.ok(delivery);
  assert.equal(delivery.payload.ephemeral_message_parameters.receiver_user_id, 200);
  assert.ok(delivery.payload.text.includes("رسالة لا يراها إلا المستلم"));
  assert.equal(delivery.payload.reply_markup.inline_keyboard[0][0].callback_data, "whisper_reply:42");
  assert.equal(DB.whisper.status, "opened");
  assert.ok(calls.some((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.receiver_user_id === 100
    && call.payload.text.includes("تم فتح همستك")));
});

test("opening a media whisper sends the stored Telegram file only to its recipient", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: JSON.stringify({ version: 1, text: "", media: { type: "photo", fileId: "photo-file-id" } }),
    status: "pending",
  });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback());

  const delivery = calls.find((call) => call.method === "sendPhoto");
  assert.ok(delivery);
  assert.equal(delivery.payload.photo, "photo-file-id");
  assert.equal(delivery.payload.ephemeral_message_parameters.receiver_user_id, 200);
  assert.equal(delivery.payload.ephemeral_message_parameters.callback_query_id, "whisper-open-callback");
  assert.equal(delivery.payload.reply_markup.inline_keyboard[0][0].callback_data, "whisper_reply:42");
  assert.equal(DB.whisper.status, "opened");
});

test("a user cannot open another member's whisper", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: JSON.stringify({ version: 1, text: "private", media: null }),
    status: "pending",
  });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback({ actorId: 201 }));

  assert.equal(DB.whisper.status, "pending");
  assert.equal(calls.some((call) => call.payload.ephemeral_message_parameters?.callback_query_id), false);
});

test("a whisper can only be opened once", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: "legacy plain-text whisper",
    status: "pending",
  });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback());
  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback());

  assert.equal(DB.whisper.status, "opened");
  assert.equal(calls.filter((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.callback_query_id).length, 1);
  const delivery = calls.find((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.callback_query_id);
  assert.ok(delivery.payload.text.includes("legacy plain-text whisper"));
});


test("callback acknowledgement failure does not reopen an already delivered whisper", async (t) => {
  const calls = mockTelegramApi(t);
  const normalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/answerCallbackQuery")) throw new Error("simulated callback acknowledgement failure");
    return normalFetch(url, options);
  };
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: JSON.stringify({ version: 1, text: "تم تسليمها", media: null }),
    status: "pending",
  });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, whisperOpenCallback());

  assert.equal(DB.whisper.status, "opened");
  assert.equal(calls.filter((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.callback_query_id).length, 1);
});

test("a delivered whisper stays locked when D1 cannot commit its opened state", async (t) => {
  const calls = mockTelegramApi(t);
  const DB = createFakeWhisperDb({
    id: 42,
    sender_user_id: 100,
    recipient_user_id: 200,
    body: JSON.stringify({ version: 1, text: "تم تسليمها مرة واحدة", media: null }),
    status: "pending",
  });
  const originalPrepare = DB.prepare.bind(DB);
  DB.prepare = (sql) => {
    const statement = originalPrepare(sql);
    if (!sql.includes("UPDATE whispers SET status='opened'")) return statement;
    return {
      bind(...values) {
        statement.bind(...values);
        return {
          async run() {
            throw new Error("simulated D1 finalization failure");
          },
        };
      },
    };
  };

  const env = { DB, TELEGRAM_BOT_TOKEN: "test-token" };
  await handleCallback(env, whisperOpenCallback());

  const deliveries = () => calls.filter((call) => call.method === "sendMessage"
    && call.payload.ephemeral_message_parameters?.callback_query_id === "whisper-open-callback");
  assert.equal(deliveries().length, 1);
  assert.equal(DB.whisper.status, "opening");
  assert.ok(calls.some((call) => call.method === "answerCallbackQuery"
    && call.payload.text.includes("لن نعيد إرسالها تلقائياً")));

  // A second callback cannot claim an indeterminate opening and deliver the secret again.
  await handleCallback(env, whisperOpenCallback());
  assert.equal(deliveries().length, 1);
  assert.equal(DB.whisper.status, "opening");
});


test("music normalization keeps tracks without previews and rejects untrusted provider pages", () => {
  const apple = normalizeMusicTracks({ results: [
    { trackId: 321, trackName: "Full track", artistName: "Artist", trackViewUrl: "https://music.apple.com/song/321" },
    { trackId: 322, trackName: "Unsafe", artistName: "Artist", trackViewUrl: "https://evil.example/song/322" },
  ] }, "apple");
  assert.equal(apple.length, 1);
  assert.equal(apple[0].preview, null);
  assert.equal(apple[0].provider, "apple");
});

test("music results merge Apple and Deezer, deduplicate tracks, and keep up to six options", () => {
  const apple = normalizeMusicTracks({ results: [
    { trackId: 101, trackName: "Song One", artistName: "Artist A", previewUrl: "https://audio.example/one", trackViewUrl: "https://music.apple.com/song/101" },
    { trackId: 102, trackName: "Song Two", artistName: "Artist B", trackViewUrl: "https://music.apple.com/song/102" },
    { trackId: 103, trackName: "Song Three", artistName: "Artist C", previewUrl: "https://audio.example/three", trackViewUrl: "https://music.apple.com/song/103" },
  ] }, "apple");
  const deezer = normalizeMusicTracks({ data: [
    { id: 201, title: "Song One", artist: { name: "Artist A" }, preview: "https://audio.example/duplicate", link: "https://www.deezer.com/track/201" },
    { id: 202, title: "Song Four", artist: { name: "Artist D" }, preview: "https://audio.example/four", link: "https://www.deezer.com/track/202" },
    { id: 203, title: "Song Five", artist: { name: "Artist E" }, preview: "https://audio.example/five", link: "https://www.deezer.com/track/203" },
    { id: 204, title: "Song Six", artist: { name: "Artist F" }, preview: "https://audio.example/six", link: "https://www.deezer.com/track/204" },
    { id: 205, title: "Song Seven", artist: { name: "Artist G" }, preview: "https://audio.example/seven", link: "https://www.deezer.com/track/205" },
  ] }, "deezer");

  const merged = mergeMusicTracks(apple, deezer);
  assert.equal(merged.length, 6);
  assert.equal(merged.filter((track) => track.title === "Song One").length, 1);
  assert.deepEqual(buildMusicKeyboardRows(merged).map((row) => row[0].callback_data), [
    "music:101", "music:102", "music:103", "deezer:202", "deezer:203", "deezer:204",
  ]);
});

function createMusicSearchDb(catalogTracks = []) {
  return {
    prepare(sql) {
      return {
        bound: [],
        bind(...values) { this.bound = values; return this; },
        async first() {
          if (sql.includes("FROM allowed_groups WHERE chat_id=? AND active=1")) return { chat_id: -100123 };
          if (sql.includes("FROM members WHERE user_id = ?")) {
            return { user_id: 77, message_count: 1, reputation_points: 1, spam_violations: 0, profanity_violations: 0 };
          }
          if (sql.includes("FROM group_members WHERE chat_id = ? AND user_id = ?")) {
            return { chat_id: -100123, user_id: 77, message_count: 1, reputation_points: 1 };
          }
          return null;
        },
        async all() {
          if (!sql.includes("FROM music_catalog")) return { results: [] };
          const terms = this.bound.filter((_, index) => index % 2 === 0)
            .map((pattern) => String(pattern).slice(1, -1));
          const normalize = (value) => String(value || "").normalize("NFKC")
            .toLocaleLowerCase().replace(/[’‘']/gu, "");
          const results = catalogTracks.filter((track) => terms.every((term) =>
            [track.title, track.artist].some((field) => normalize(field).includes(normalize(term)))
          ));
          return { results: results.slice(0, 6) };
        },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
}

test("music search combines both providers when one returns only a partial result set", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://itunes.apple.com/search")) {
      calls.push("apple");
      return new Response(JSON.stringify({ results: [
        { trackId: 101, trackName: "Song One", artistName: "Artist A", previewUrl: "https://audio.example/one", trackViewUrl: "https://music.apple.com/song/101" },
        { trackId: 102, trackName: "Song Two", artistName: "Artist B", trackViewUrl: "https://music.apple.com/song/102" },
        { trackId: 103, trackName: "Song Three", artistName: "Artist C", previewUrl: "https://audio.example/three", trackViewUrl: "https://music.apple.com/song/103" },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.deezer.com/search")) {
      calls.push("deezer");
      return new Response(JSON.stringify({ data: [
        { id: 202, title: "Song Four", artist: { name: "Artist D" }, preview: "https://audio.example/four", link: "https://www.deezer.com/track/202" },
        { id: 203, title: "Song Five", artist: { name: "Artist E" }, preview: "https://audio.example/five", link: "https://www.deezer.com/track/203" },
        { id: 204, title: "Song Six", artist: { name: "Artist F" }, preview: "https://audio.example/six", link: "https://www.deezer.com/track/204" },
        { id: 205, title: "Song Seven", artist: { name: "Artist G" }, preview: "https://audio.example/seven", link: "https://www.deezer.com/track/205" },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.telegram.org/")) {
      const method = target.split("/").pop();
      calls.push(method);
      return new Response(JSON.stringify({ ok: true, result: { message_id: 900 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected music test URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleMessage({
    DB: createMusicSearchDb(),
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat: { id: -100123, type: "supergroup", title: "Music test" },
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 55,
    text: "/music Radiohead",
    entities: [],
  });

  assert.ok(calls.includes("apple"));
  assert.ok(calls.includes("deezer"));
  assert.ok(calls.includes("sendMessage"));
});

test("music search still returns Deezer results when Apple search is unavailable", async (t) => {
  const originalFetch = globalThis.fetch;
  let sentMessage = null;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://itunes.apple.com/search")) {
      return new Response("unavailable", { status: 503 });
    }
    if (target.startsWith("https://api.deezer.com/search")) {
      return new Response(JSON.stringify({ data: [
        { id: 202, title: "Song Four", artist: { name: "Artist D" }, preview: "https://audio.example/four", link: "https://www.deezer.com/track/202" },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.telegram.org/")) {
      const method = target.split("/").pop();
      if (method === "sendMessage") sentMessage = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true, result: { message_id: 901 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected music test URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleMessage({
    DB: createMusicSearchDb(),
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat: { id: -100123, type: "supergroup", title: "Music test" },
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 56,
    text: "/موسيقى أغنية عربية",
    entities: [],
  });

  assert.ok(sentMessage);
  assert.equal(sentMessage.reply_markup.inline_keyboard[0][0].callback_data, "deezer:202");
});

test("يوت search sends a complete Telegram file from the licensed catalog before provider previews", async (t) => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://api.telegram.org/")) {
      const method = target.split("/").pop();
      sent.push({ method, payload: JSON.parse(options.body || "{}") });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 904 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Provider search should not run when a catalog match exists: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleMessage({
    DB: createMusicSearchDb([{
      id: 17, title: "Army Dreamers", artist: "Kate Bush",
      telegram_file_id: "telegram-full-audio-file-id",
      source_url: "https://example.com/source",
      license_label: "Direct permission",
      license_url: "https://example.com/permission",
    }]),
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat: { id: -100123, type: "supergroup", title: "Music test" },
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 58,
    text: "يوت Army Dreamers",
    entities: [],
  });

  const audio = sent.find((entry) => entry.method === "sendAudio");
  assert.ok(audio);
  assert.equal(audio.payload.audio, "telegram-full-audio-file-id");
  assert.ok(audio.payload.caption.includes("Direct permission"));
  assert.equal(audio.payload.reply_markup.inline_keyboard[0].length, 2);
});

test("يوت catalog search matches artist and title across a dash-separated query", async (t) => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith("https://api.telegram.org/")) {
      throw new Error("Provider search should not run when the full catalog track matches: " + target);
    }
    const method = target.split("/").pop();
    sent.push({ method, payload: JSON.parse(options.body || "{}") });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 906 } }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleMessage({
    DB: createMusicSearchDb([
      {
        id: 31, title: "God's Plan", artist: "Drake",
        telegram_file_id: "full-drake-gods-plan",
        source_url: "https://example.com/drake-gods-plan",
        license_label: "Direct permission",
        license_url: "https://example.com/drake-license",
      },
      {
        id: 32, title: "Hotline Bling", artist: "Drake",
        telegram_file_id: "unrelated-drake-track",
        source_url: "https://example.com/hotline-bling",
        license_label: "Direct permission",
        license_url: "https://example.com/drake-license",
      },
      {
        id: 33, title: "God's Plan", artist: "Another Artist",
        telegram_file_id: "wrong-artist-track",
        source_url: "https://example.com/wrong-artist",
        license_label: "Direct permission",
        license_url: "https://example.com/other-license",
      },
    ]),
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat: { id: -100123, type: "supergroup", title: "Music test" },
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 59,
    text: "يوت Drake - God's Plan",
    entities: [],
  });

  const audio = sent.find((entry) => entry.method === "sendAudio");
  assert.ok(audio);
  assert.equal(audio.payload.audio, "full-drake-gods-plan");
});

test("catalog selection callback sends the selected full audio file", async (t) => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  const track = {
    id: 41, title: "God's Plan", artist: "Drake",
    telegram_file_id: "full-drake-gods-plan",
    source_url: "https://example.com/drake-gods-plan",
    license_label: "Direct permission",
    license_url: "https://example.com/drake-license",
  };
  const DB = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() { return sql.includes("FROM music_catalog WHERE id=?") ? track : null; },
      };
    },
  };
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (!target.startsWith("https://api.telegram.org/")) throw new Error("Unexpected URL: " + target);
    const method = target.split("/").pop();
    sent.push({ method, payload: JSON.parse(options.body || "{}") });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 907 } }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleCallback({ DB, TELEGRAM_BOT_TOKEN: "test-token" }, {
    id: "catalog-callback",
    data: "catalog:41",
    from: { id: 77 },
    message: { chat: { id: -100123 } },
  });

  const audio = sent.find((entry) => entry.method === "sendAudio");
  assert.ok(audio);
  assert.equal(audio.payload.audio, "full-drake-gods-plan");
});

test("private catalog upload stores only admin-submitted full audio with a rights declaration", async (t) => {
  const originalFetch = globalThis.fetch;
  const writes = [];
  const sent = [];
  const DB = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async all() { return { results: [] }; },
        async first() { return null; },
        async run() { writes.push({ sql, values: this.values }); return { meta: { changes: 1 } }; },
      };
    },
  };
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://api.telegram.org/")) {
      sent.push(JSON.parse(options.body || "{}"));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 905 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected upload test URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await processUpdate({
    message: {
      chat: { id: 123, type: "private" },
      from: { id: 123, first_name: "Owner", is_bot: false },
      audio: { file_id: "full-file-id", file_size: 1024, title: "Track" },
      caption: "/catalog_add Track | Artist | https://example.com/source | CC BY 4.0 | https://creativecommons.org/licenses/by/4.0/ | CONFIRM RIGHTS",
    },
  }, { DB, TELEGRAM_BOT_TOKEN: "test-token", MUSIC_CATALOG_ADMIN_IDS: "123" });

  const insert = writes.find((write) => write.sql.includes("INSERT INTO music_catalog"));
  assert.ok(insert);
  assert.ok(insert.values.includes("full-file-id"));
  assert.ok(sent.some((payload) => String(payload.text || "").includes("أُضيف الملف الكامل")));
});

test("single-title music search retries alternate Apple storefronts without adding an artist", async (t) => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  let sentMessage = null;
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(String(url));
    if (target.hostname === "itunes.apple.com" && target.pathname === "/search") {
      const term = target.searchParams.get("term");
      const country = target.searchParams.get("country");
      requested.push({ term, country });
      if (country === "US") {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      if (country === "GB") {
        return new Response(JSON.stringify({ results: [{
          trackId: 777,
          trackName: "Thunder",
          artistName: "Imagine Dragons",
          trackTimeMillis: 224000,
          trackViewUrl: "https://music.apple.com/song/777",
        }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    if (target.hostname === "api.deezer.com" && target.pathname === "/search") {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (target.hostname === "api.telegram.org") {
      const method = target.pathname.split("/").pop();
      if (method === "sendMessage") sentMessage = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true, result: { message_id: 902 } }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected music test URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleMessage({
    DB: createMusicSearchDb(),
    MAIN_GROUP_IDS: "[-100123]",
    TELEGRAM_BOT_TOKEN: "test-token",
  }, {
    chat: { id: -100123, type: "supergroup", title: "Music test" },
    from: { id: 77, first_name: "Member", is_bot: false },
    message_id: 57,
    text: "/music Thunder",
    entities: [],
  });

  assert.ok(requested.every((item) => item.term === "Thunder"));
  assert.ok(requested.some((item) => item.country === "GB"));
  assert.ok(sentMessage);
  assert.equal(sentMessage.reply_markup.inline_keyboard[0][0].callback_data, "music:777");
  assert.ok(sentMessage.text.includes("وجدت 1 خيارات"));
});

test("an Apple track without a preview still gets an official full-track link", async (t) => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = target.split("/").pop();
    if (target.startsWith("https://itunes.apple.com/lookup")) {
      return new Response(JSON.stringify({ results: [{
        trackId: 321,
        trackName: "Full track",
        artistName: "Artist",
        trackViewUrl: "https://music.apple.com/song/321",
      }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.telegram.org/")) {
      sent.push({ method, payload: JSON.parse(options.body || "{}") });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected music callback URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleCallback({ TELEGRAM_BOT_TOKEN: "test-token" }, {
    id: "music-callback",
    data: "music:321",
    from: { id: 77 },
    message: { chat: { id: -100123 } },
  });

  const message = sent.find((call) => call.method === "sendMessage");
  assert.ok(message);
  assert.equal(message.payload.reply_markup.inline_keyboard[0][0].url, "https://music.apple.com/song/321");
  assert.ok(message.payload.text.includes("لا تتوفر معاينة"));
});

test("music preview message includes a link to the complete official track", async (t) => {
  const originalFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = target.split("/").pop();
    if (target.startsWith("https://itunes.apple.com/lookup")) {
      return new Response(JSON.stringify({ results: [{
        trackId: 654,
        trackName: "Preview track",
        artistName: "Artist",
        previewUrl: "https://audio.example/preview",
        trackViewUrl: "https://music.apple.com/song/654",
      }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.startsWith("https://api.telegram.org/")) {
      sent.push({ method, payload: JSON.parse(options.body || "{}") });
      return new Response(JSON.stringify({ ok: true, result: true }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error("Unexpected music callback URL: " + target);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleCallback({ TELEGRAM_BOT_TOKEN: "test-token" }, {
    id: "music-callback",
    data: "music:654",
    from: { id: 77 },
    message: { chat: { id: -100123 } },
  });

  const audio = sent.find((call) => call.method === "sendAudio");
  assert.ok(audio);
  assert.equal(audio.payload.audio, "https://audio.example/preview");
  assert.equal(audio.payload.reply_markup.inline_keyboard[0][0].url, "https://music.apple.com/song/654");
  assert.ok(audio.payload.caption.includes("معاينة قصيرة"));
});


test("music metadata distinguishes full track duration from the short preview", () => {
  const apple = normalizeMusicTracks({ results: [{
    trackId: 654,
    trackName: "Apple track",
    artistName: "Artist",
    trackTimeMillis: 225000,
    previewUrl: "https://audio.example/preview",
    trackViewUrl: "https://music.apple.com/song/654",
  }] }, "apple");
  const deezer = normalizeMusicTracks({ data: [{
    id: 987,
    title: "Deezer track",
    artist: { name: "Artist" },
    duration: 245,
    preview: "https://audio.example/preview",
    link: "https://www.deezer.com/track/987",
  }] }, "deezer");

  assert.equal(apple[0].duration, 225);
  assert.equal(deezer[0].duration, 245);
  assert.equal(formatMusicDuration(225), "3:45");
  assert.equal(formatMusicDuration(30), "0:30");
  assert.equal(formatMusicDuration(null), null);
  assert.match(buildMusicKeyboardRows(apple)[0][0].text, /3:45/);
});
