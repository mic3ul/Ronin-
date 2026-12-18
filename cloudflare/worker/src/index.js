const WEBHOOK_PATH = "/telegram/webhook";
const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULTS = { links: 20, media: 15, emoji: 15, drug: 30, burstRep: 15, burstWindow: 120, burstCount: 4, autoban: 20, autobanRep: 50 };

export function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

export function isDrugSpam(value) {
  if (typeof value !== "string" || value.length > 80) return false;
  const normalized = value.normalize("NFKC").toLocaleLowerCase()
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "")
    .replace(/a/g, "а").replace(/o/g, "о").replace(/p/g, "р");
  return /^(?:(?:на\s+)?проб[ау]|\d{1,2}(?:[.,]\d{1,2})?\s*(?:гр|г|gr|g)|(?:(?:на\s+)?проб[ау])\s+\d{1,2}(?:[.,]\d{1,2})?\s*(?:гр|г|gr|g)|\d{1,2}(?:[.,]\d{1,2})?\s*(?:гр|г|gr|g)\s+(?:на\s+)?проб[ау])$/u.test(normalized);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"]/g, (char) => char === "&" ? "&amp;" : char === "<" ? "&lt;" : char === ">" ? "&gt;" : "&quot;");
}

export function formatModerationFailureMessage(error) {
  const detail = escapeHtml(String(error?.message ?? error ?? "خطأ غير معروف").slice(0, 220));
  return "تعذر تنفيذ الأمر: " + detail + "\nتأكد أن رونين مشرف ويملك صلاحية تقييد الأعضاء.";
}

export const WHISPER_HELP_TEXT = [
  "✉️ <b>طريقة إرسال همسة</b>",
  "1. اعمل رداً على رسالة المستلم واكتب <code>همسة</code>، أو استخدم <code>/whisper @username</code> إذا كان المستلم قد بدأ البوت في الخاص سابقاً.",
  "2. اختر نصاً أو وسائط، ثم اضغط «فتح المحرر» في الرسالة التي تظهر لك وحدك داخل المجموعة.",
  "3. افتح محادثة رونين الخاصة واضغط Start إذا طلب Telegram ذلك، ثم أرسل محتوى الهمسة هناك.",
  "4. يتلقى المستلم زر فتح فقط؛ لا يظهر محتوى الهمسة في المجموعة قبل أن يفتحه بنفسه.",
  "لا تكتب محتوى الهمسة بعد الأمر داخل المجموعة."
].join("\n");

export function formatReportMessage(chat, target, reporter, text) {
  const chatName = escapeHtml(chat?.title || chat?.id || "مجموعة");
  const targetName = escapeHtml(target?.first_name || "عضو");
  const excerpt = escapeHtml(String(text || "").slice(0, 600));
  return "<b>بلاغ جديد</b>\nالمجموعة: " + chatName
    + "\nالعضو المبلّغ عنه: " + targetName + " (<code>" + Number(target?.id || 0) + "</code>)"
    + "\nمقدّم البلاغ: <code>" + Number(reporter?.id || 0) + "</code>"
    + "\nالرسالة: " + excerpt;
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function parseIds(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    if (!Array.isArray(parsed)) return new Set();

    const ids = parsed.flatMap((entry) => {
      if (typeof entry === "number") {
        return Number.isSafeInteger(entry) ? [entry] : [];
      }
      if (typeof entry === "string" && /^-?\d+$/.test(entry)) {
        const id = Number(entry);
        return Number.isSafeInteger(id) ? [id] : [];
      }
      return [];
    });
    return new Set(ids);
  } catch {
    return new Set();
  }
}
export function isConfiguredGroup(env, chatId) {
  const id = typeof chatId === "number"
    ? chatId
    : typeof chatId === "string" && /^-?\d+$/.test(chatId)
      ? Number(chatId)
      : NaN;
  return Number.isSafeInteger(id) && parseIds(env?.MAIN_GROUP_IDS).has(id);
}
function isGroup(chat) { return chat && (chat.type === "group" || chat.type === "supergroup"); }
function getText(message) { return message.text || message.caption || ""; }
export function normalizeCommandToken(token) {
  return String(token ?? "").replace(/@[^@]+$/, "").toLowerCase();
}
export function extractMusicQuery(normalizedText, buttonCommand = null) {
  const commandText = buttonCommand || normalizedText || "";
  return String(commandText).replace(/^(?:\/music|\/موسيقى|\/يوت)(?:@\w+)?\s*/i, "").trim();
}

export function normalizeMusicSearchQuery(query) {
  return String(query ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 100);
}

export function normalizeMusicCatalogTerms(query) {
  const normalized = String(query ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/[’‘'´]/gu, "")
    .replace(/[-\u2010-\u2015\u2212]+/gu, " ");
  return Array.from(new Set(normalized.match(/[\p{L}\p{N}]+/gu) || [])).slice(0, 8);
}

export function isMusicSearchCommand(command) {
  return command === "/music" || command === "/موسيقى" || command === "/يوت";
}
function isMedia(message) { return ["photo", "video", "document", "audio", "voice", "video_note", "animation", "sticker"].some((key) => Boolean(message[key])); }
function containsLink(message, text) {
  const entities = (message.entities || []).concat(message.caption_entities || []);
  return entities.some((item) => item.type === "url" || item.type === "text_link") || /(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/)/i.test(text);
}
function isSingleEmoji(text) {
  const compact = text.replace(/[\s\uFE0F\u200D\u200E\u200F]/g, "");
  return compact.length > 0 && compact.length <= 16 && /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\u200E\u200F\s]+$/u.test(text);
}
function escapeRegex(value) { return value.replace(/[.*+?^$()|[\]\\]/g, "\\$&"); }
function getSpamReason(text, env) {
  const lowered = text.toLocaleLowerCase();
  const tokens = (env.SPAM_TOKENS || "official_vpnbot,rkt_vpn_bot,vpnbot,vpn_bot,oflvpn").split(",").map((s) => s.trim().toLocaleLowerCase()).filter(Boolean);
  if (tokens.some((token) => lowered.includes(token))) return "known spam pattern";
  if (env.DRUG_SPAM_ENABLED !== "false" && isDrugSpam(text)) return "drug-shop bait";
  const terms = (env.PROFANITY_TERMS || "").split("|").map((s) => s.trim()).filter(Boolean);
  if (terms.some((term) => new RegExp("(^|[^\\p{L}\\p{N}_])" + escapeRegex(term) + "($|[^\\p{L}\\p{N}_])", "iu").test(text))) return "profanity";
  return null;
}
async function telegram(env, method, payload) {
  const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/" + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error("Telegram " + method + " failed: " + (data.description || response.status));
  return data.result;
}
async function telegramConfirmed(env, method, payload) {
  const result = await telegram(env, method, payload);
  if (result !== true) throw new Error("Telegram " + method + " did not confirm the action");
  return true;
}
const RONIN_KEYBOARD = {
  keyboard: [
    [{ text: "🎮 الألعاب" }, { text: "👤 ملفي" }, { text: "🏆 المتصدرون" }],
    [{ text: "🧠 سؤال" }, { text: "🚘 سيارات" }, { text: "🎭 صراحة" }],
    [{ text: "✊ حجر ورقة مقص" }, { text: "⚖️ هذا أم ذاك" }, { text: "🪙 رمية عملة" }],
    [{ text: "📅 حضوري" }, { text: "📜 المساعدة" }, { text: "🆔 معرّفاتي" }],
    [{ text: "📩 همسة" }, { text: "🎵 موسيقى" }, { text: "📋 القوانين" }, { text: "🚨 بلاغ" }]
  ],
  resize_keyboard: true,
  is_persistent: true,
  input_field_placeholder: "اختر أمراً من قائمة رونين"
};

const CATEGORY_CARDS = {
  games: { title: "🎲 الألعاب والتحديات", photo: "https://images.unsplash.com/photo-1606167668584-78701c57f13d?w=1000&auto=format&fit=crop&q=85", description: "اختر لعبة وابدأ التحدي مع المجموعة.", buttons: [[["سؤال سريع","/سؤال"],["تحدي السيارات","/سيارات"]],[["صراحة","/صراحة"],["هذا أم ذاك","/هذا_ام_ذاك"]],[["حجر ورقة مقص","/حجر"],["رمية عملة","/عملة"]]] },
  profile: { title: "👤 الملف والتفاعل", photo: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=1000&auto=format&fit=crop&q=85", description: "تابع مستواك ونقاطك وترتيبك داخل المجموعة.", buttons: [[["ملفي","/ملفي"],["المتصدرون","/المتصدرين"]],[["الحضور اليومي","/حضور"],["معرّفاتي","/ايدي"]]] },
  ranks: { title: "🏅 الرتب", photo: "https://images.unsplash.com/photo-1513151233558-d860c5398176?w=1000&auto=format&fit=crop&q=85", description: "نظام الرتب والصلاحيات داخل المجموعة.", buttons: [[["عرض الرتب","/الرتب"]]] },
  moderation: { title: "🛡️ الإدارة والحماية", photo: "https://images.unsplash.com/photo-1560253023-3ec5d502959f?w=1000&auto=format&fit=crop&q=85", description: "أوامر الإشراف تعمل بالرد على رسالة العضو.", buttons: [[["القوانين","/القوانين"],["طريقة البلاغ","/بلاغ"]]] },
  privacy: { title: "✉️ الخصوصية والموسيقى", photo: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=1000&auto=format&fit=crop&q=85", description: "أرسل همسة بالرد على رسالة العضو، اختر نصاً أو وسائط، ثم أكملها في الخاص. الردود تصل سراً داخل المجموعة.", buttons: [[["شرح الهمسة","/whisper_help"],["بحث موسيقي","/موسيقى"]]] }
};
async function sendCategoryCard(env, chatId, key) {
  const card = CATEGORY_CARDS[key];
  if (!card) return;
  const keyboard = card.buttons.map(row => row.map(([label, command]) => ({ text: label, callback_data: "cmd:" + command })));
  keyboard.push([{ text: "↩️ رجوع للفئات", callback_data: "menu:home" }]);
  const payload = { chat_id: chatId, photo: card.photo, caption: "<b>" + card.title + "</b>\n" + card.description, parse_mode: "HTML", reply_markup: { inline_keyboard: keyboard } };
  try { await telegram(env, "sendPhoto", payload); }
  catch (error) { console.warn("Category image unavailable", key, error); await sendText(env, chatId, payload.caption, { reply_markup: payload.reply_markup }); }
}
async function sendCategoryHome(env, chatId) {
  await sendText(env, chatId, "⚔️ <b>دليل رونين</b>\nاختر القسم الذي تريد فتحه:", {
    reply_markup: { inline_keyboard: [
      [{ text: "🎲 الألعاب", callback_data: "menu:games" }, { text: "👤 الملف والتفاعل", callback_data: "menu:profile" }],
      [{ text: "🏅 الرتب", callback_data: "menu:ranks" }, { text: "🛡️ الإدارة", callback_data: "menu:moderation" }],
      [{ text: "✉️ الهمسات والموسيقى", callback_data: "menu:privacy" }]
    ] }
  });
}
function isHttpsMusicUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isMusicPageUrl(value, provider) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (provider === "apple") return host === "apple.com" || host.endsWith(".apple.com");
    if (provider === "deezer") return host === "deezer.com" || host.endsWith(".deezer.com");
    return false;
  } catch {
    return false;
  }
}

export function normalizeMusicTracks(data, provider) {
  const entries = provider === "apple" ? data?.results : provider === "deezer" ? data?.data : null;
  if (!Array.isArray(entries) || !["apple", "deezer"].includes(provider)) return [];
  return entries.flatMap((track) => {
    const id = String(provider === "apple" ? track?.trackId ?? "" : track?.id ?? "");
    const previewUrl = provider === "apple" ? track?.previewUrl : track?.preview;
    const page = provider === "apple" ? track?.trackViewUrl : track?.link;
    if (!/^\d{1,15}$/.test(id) || !isMusicPageUrl(page, provider)) return [];
    return [{
      id,
      provider,
      title: String(provider === "apple" ? track.trackName || "مقطع موسيقي" : track.title || "مقطع موسيقي"),
      artist: String(provider === "apple" ? track.artistName || "" : track.artist?.name || ""),
      preview: isHttpsMusicUrl(previewUrl) ? String(previewUrl) : null,
      duration: (() => {
        const raw = provider === "apple" ? Number(track?.trackTimeMillis) / 1000 : Number(track?.duration);
        return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
      })(),
      page: String(page),
    }];
  });
}

export function mergeMusicTracks(...groups) {
  const unique = new Map();
  for (const track of groups.flat()) {
    if (!track || !["apple", "deezer"].includes(track.provider)) continue;
    const title = String(track.title || "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const artist = String(track.artist || "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const key = title && artist ? title + "|" + artist : track.provider + ":" + track.id;
    const existing = unique.get(key);
    if (!existing || (!existing.preview && track.preview)) unique.set(key, track);
  }
  return Array.from(unique.values()).slice(0, 6);
}

export function formatMusicDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return null;
  const total = Math.round(value);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

export function buildMusicKeyboardRows(tracks, provider = null) {
  if (!Array.isArray(tracks)) return [];
  return tracks.slice(0, 6).flatMap((track) => {
    const trackProvider = track?.provider || provider;
    const prefix = trackProvider === "apple" ? "music:" : trackProvider === "deezer" ? "deezer:" : null;
    const id = String(track?.id ?? "");
    if (!prefix || !/^\d{1,15}$/.test(id)) return [];
    const title = String(track.title || "مقطع موسيقي");
    const artist = String(track.artist || "");
    const source = trackProvider === "apple" ? " " : "🎧 ";
    const duration = formatMusicDuration(track.duration);
    const timing = duration ? duration + " · " : "";
    return [{ text: (source + timing + title + (artist ? " — " + artist : "")).slice(0, 60), callback_data: prefix + id }];
  }).map((button) => [button]);
}

function musicProviderName(provider) {
  return provider === "apple" ? "Apple Music" : "Deezer";
}

async function sendMusicLink(env, chatId, title, performer, page, provider, duration = null) {
  const source = musicProviderName(provider);
  const fullDuration = formatMusicDuration(duration);
  await sendText(env, chatId,
    "🎵 <b>" + escapeHtml(title || "مقطع موسيقي") + "</b>\n" + escapeHtml(performer || "") +
    (fullDuration ? "\nمدة الأغنية الكاملة: " + fullDuration : "") +
    "\nلا تتوفر معاينة صوتية لهذا المقطع. للاستماع إلى الأغنية كاملة افتحها عبر " + source + ".",
    { reply_markup: { inline_keyboard: [[{ text: "🎧 افتح الأغنية في " + source, url: page }]] } });
}

async function fetchMusicProviderTracks(provider, query, country = null) {
  const encoded = encodeURIComponent(query);
  const url = provider === "apple"
    ? "https://itunes.apple.com/search?term=" + encoded + "&entity=song&limit=20" +
      (country ? "&country=" + encodeURIComponent(country) : "")
    : "https://api.deezer.com/search?q=" + encoded + "&limit=20";
  const response = await fetch(url, {
    headers: { "accept": "application/json" },
    signal: AbortSignal.timeout(11000),
  });
  if (!response.ok) throw new Error(provider + " HTTP " + response.status);
  const data = await response.json();
  if (provider === "deezer" && data?.error) {
    throw new Error("Deezer API " + String(data.error.message || "returned an error"));
  }
  return normalizeMusicTracks(data, provider);
}

export function parseMusicCatalogUploadCaption(caption) {
  const match = String(caption ?? "").trim().match(/^\/catalog_add(?:@\w+)?\s+([\s\S]+)$/i);
  if (!match) return null;
  const parts = match[1].split("|").map((part) => part.trim());
  if (parts.length !== 6) return null;
  const [title, artist, sourceUrl, licenseLabel, licenseUrl, confirmation] = parts;
  const isHttps = (value) => {
    try { return new URL(value).protocol === "https:"; } catch { return false; }
  };
  if (!title || title.length > 160 || !artist || artist.length > 120 ||
      !licenseLabel || licenseLabel.length > 80 ||
      !isHttps(sourceUrl) || !isHttps(licenseUrl) ||
      confirmation.toUpperCase() !== "CONFIRM RIGHTS") return null;
  return { title, artist, sourceUrl, licenseLabel, licenseUrl };
}

export function isMusicCatalogAdmin(env, userId) {
  const raw = String(env?.MUSIC_CATALOG_ADMIN_IDS ?? "").trim();
  if (!raw) return false;
  let values;
  try {
    const parsed = JSON.parse(raw);
    values = Array.isArray(parsed) ? parsed : raw.split(",");
  } catch {
    values = raw.split(",");
  }
  const allowed = new Set(values.map((value) => Number(String(value).trim()))
    .filter((value) => Number.isSafeInteger(value) && value > 0));
  return allowed.has(Number(userId));
}

async function handleMusicCatalogUpload(env, message) {
  const caption = String(message?.caption || message?.text || "").trim();
  if (!/^\/catalog_add(?:@\w+)?(?:\s|$)/i.test(caption)) return false;
  if (message?.chat?.type !== "private") {
    await sendText(env, message.chat.id, "أرسل الملفات المرخّصة إلى البوت في الخاص فقط.");
    return true;
  }
  if (!isMusicCatalogAdmin(env, message?.from?.id)) {
    await sendText(env, message.chat.id, "هذا الأمر متاح لمشرفي كتالوج الموسيقى فقط.");
    return true;
  }
  const audio = message.audio;
  if (!audio?.file_id) {
    await sendText(env, message.chat.id,
      "أرفق ملفاً صوتياً كـ Audio واكتب في وصفه:\n" +
      "<code>/catalog_add العنوان | الفنان | رابط المصدر | نوع الترخيص | رابط إثبات الترخيص | CONFIRM RIGHTS</code>");
    return true;
  }
  if (Number(audio.file_size || 0) > 50 * 1024 * 1024) {
    await sendText(env, message.chat.id, "حجم الملف يتجاوز حد Telegram الحالي لإرسال الصوت عبر البوت (50 MB).");
    return true;
  }
  const metadata = parseMusicCatalogUploadCaption(caption);
  if (!metadata) {
    await sendText(env, message.chat.id,
      "بيانات الكتالوج غير مكتملة أو غير صالحة. أضف العنوان والفنان وروابط المصدر والترخيص، واكتب CONFIRM RIGHTS في النهاية.");
    return true;
  }
  await env.DB.prepare(
    "INSERT INTO music_catalog (title, artist, telegram_file_id, source_url, license_label, license_url, uploaded_by) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(telegram_file_id) DO UPDATE SET title=excluded.title, artist=excluded.artist, source_url=excluded.source_url, license_label=excluded.license_label, license_url=excluded.license_url, uploaded_by=excluded.uploaded_by"
  ).bind(metadata.title, metadata.artist, audio.file_id, metadata.sourceUrl,
    metadata.licenseLabel, metadata.licenseUrl, message.from.id).run();
  await sendText(env, message.chat.id,
    "✅ أُضيف الملف الكامل إلى كتالوج Ronin. سيظهر عند البحث عن العنوان.\n" +
    "<b>تذكير:</b> تأكد أن الترخيص أو إذن صاحب الحقوق يسمح بإعادة إرسال الملف عبر Telegram.");
  return true;
}

async function sendMusicCatalogTrack(env, chatId, track) {
  await telegram(env, "sendAudio", {
    chat_id: chatId,
    audio: track.telegram_file_id,
    title: String(track.title || "مقطع موسيقي").slice(0, 64),
    performer: String(track.artist || "").slice(0, 64),
    caption: "🎵 <b>" + escapeHtml(track.title || "مقطع موسيقي") + "</b>\n" +
      escapeHtml(track.artist || "") +
      "\nالترخيص: " + escapeHtml(track.license_label || "وفق بيانات صاحب الملف") +
      "\n<code>Done : @RoninBot</code>",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[
      { text: "صفحة المصدر", url: track.source_url },
      { text: "تفاصيل الترخيص", url: track.license_url }
    ]] }
  });
}

async function searchMusicCatalog(env, chatId, query) {
  try {
    const terms = normalizeMusicCatalogTerms(query);
    if (!terms.length) return false;
    const clauses = terms.map(() =>
      "(replace(replace(lower(title), char(39), ''), '’', '') LIKE ? " +
      "OR replace(replace(lower(artist), char(39), ''), '’', '') LIKE ?)"
    );
    const parameters = terms.flatMap((term) => {
      const pattern = "%" + term + "%";
      return [pattern, pattern];
    });
    const result = await env.DB.prepare(
      "SELECT id, title, artist, telegram_file_id, source_url, license_label, license_url " +
      "FROM music_catalog WHERE " + clauses.join(" AND ") +
      " ORDER BY title COLLATE NOCASE LIMIT 6"
    ).bind(...parameters).all();
    const tracks = result.results || [];
    if (!tracks.length) return false;
    if (tracks.length === 1) {
      await sendMusicCatalogTrack(env, chatId, tracks[0]);
      return true;
    }
    await sendText(env, chatId, "🎵 <b>ملفات كاملة مرخّصة في كتالوج Ronin:</b>",
      { reply_markup: { inline_keyboard: tracks.map((track) => [{
        text: (String(track.title || "مقطع") + " — " + String(track.artist || "")).slice(0, 60),
        callback_data: "catalog:" + track.id,
      }]) } });
    return true;
  } catch (error) {
    console.warn("Music catalog lookup unavailable; falling back to provider search", error);
    return false;
  }
}

async function searchMusic(env, chatId, query) {
  const clean = normalizeMusicSearchQuery(query);
  if (!clean) {
    await sendText(env, chatId, "اكتب اسم الأغنية بعد «/موسيقى». مثال: /موسيقى Thunder");
    return;
  }

  if (await searchMusicCatalog(env, chatId, clean)) return;

  // The title is a complete search query by itself; an artist name is optional.
  const primary = await Promise.allSettled([
    fetchMusicProviderTracks("apple", clean, "US"),
    fetchMusicProviderTracks("deezer", clean),
  ]);
  const attempts = [...primary];
  let tracks = mergeMusicTracks(...primary
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value));

  // Storefront availability can differ. Retry the exact same title in other
  // Apple storefronts only when the first pass produced no usable tracks.
  if (!tracks.length) {
    const fallback = await Promise.allSettled([
      fetchMusicProviderTracks("apple", clean, "GB"),
      fetchMusicProviderTracks("apple", clean, "CA"),
    ]);
    attempts.push(...fallback);
    tracks = mergeMusicTracks(...attempts
      .filter((result) => result.status === "fulfilled")
      .map((result) => result.value));
  }

  const failedAttempts = attempts.filter((result) => result.status === "rejected");
  for (const failure of failedAttempts) console.warn("Music provider search failed", failure.reason);

  const successfulAttempts = attempts.length - failedAttempts.length;
  if (!tracks.length && successfulAttempts === 0) {
    throw new Error("All music search attempts failed");
  }
  if (!tracks.length) {
    await sendText(env, chatId,
      "لم أعثر على الأغنية بهذا العنوان في مصادر البحث المتاحة. لا تحتاج إلى كتابة اسم الفنان؛ تأكد فقط من تهجئة العنوان أو جرّب لاحقاً." +
      (failedAttempts.length ? "\nبعض مصادر البحث غير متاحة مؤقتاً." : ""));
    return;
  }

  const previewCount = tracks.filter((track) => track.preview).length;
  const note = previewCount
    ? "المدة بجانب الاسم هي مدة الأغنية الكاملة؛ المعاينة الصوتية أقصر ويحدد طولها المصدر. رابط الاستماع الكامل سيظهر بعد الاختيار."
    : "المدة بجانب الاسم هي مدة الأغنية الكاملة؛ لا تتوفر معاينات صوتية لهذه النتائج، لكن رابط الخدمة الرسمية سيظهر بعد الاختيار.";
  await sendText(env, chatId,
    "🎵 <b>نتائج البحث عن:</b> " + escapeHtml(clean) +
    "\nوجدت " + tracks.length + " خيارات من Apple Music وDeezer.\n" + note,
    { reply_markup: { inline_keyboard: buildMusicKeyboardRows(tracks) } });
}

async function sendMusicAudio(env, chatId, preview, title, performer, page, provider, duration = null) {
  const source = musicProviderName(provider);
  const fullDuration = formatMusicDuration(duration);
  const fullTrackButton = { text: "🎧 افتح الأغنية كاملة في " + source, url: page };
  try {
    await telegram(env, "sendAudio", {
      chat_id: chatId,
      audio: preview,
      title: String(title || "مقطع موسيقي").slice(0, 64),
      performer: String(performer || "").slice(0, 64),
      caption: "🎵 <b>" + escapeHtml(title || "مقطع موسيقي") + "</b>\n" +
        escapeHtml(performer || "") +
        (fullDuration ? "\nمدة الأغنية الكاملة: " + fullDuration : "") +
        "\nالملف المرسل معاينة قصيرة يوفرها المصدر؛ للاستماع الكامل افتح الرابط الرسمي أدناه.",
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[fullTrackButton]] },
    });
  } catch (error) {
    console.warn("Telegram could not fetch music preview; sending links instead", error);
    await sendText(env, chatId,
      "🎵 <b>" + escapeHtml(title || "مقطع موسيقي") + "</b>\n" + escapeHtml(performer || "") +
      "\nتعذر تشغيل المعاينة داخل Telegram؛ يمكنك فتح الأغنية من المصدر الرسمي.",
      { reply_markup: { inline_keyboard: [[
        { text: "▶️ استمع للمعاينة", url: preview },
        fullTrackButton,
      ]] } });
  }
}

async function sendMusicPreview(env, callback, trackId) {
  const response = await fetch("https://itunes.apple.com/lookup?id=" + encodeURIComponent(trackId));
  if (!response.ok) throw new Error("Music lookup unavailable");
  const data = await response.json();
  const track = (data.results || []).find((item) =>
    item.trackId === Number(trackId) && isMusicPageUrl(item.trackViewUrl, "apple")
  );
  if (!track) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "رابط هذا المقطع غير متاح حالياً.", show_alert: true });
    return;
  }
  await telegram(env, "answerCallbackQuery", {
    callback_query_id: callback.id,
    text: track.previewUrl ? "🎵 جارٍ تجهيز المعاينة القصيرة." : "لا تتوفر معاينة؛ أرسلنا رابط الأغنية الكاملة.",
  });
  if (isHttpsMusicUrl(track.previewUrl)) {
    await sendMusicAudio(env, callback.message.chat.id, track.previewUrl, track.trackName, track.artistName, track.trackViewUrl, "apple", Number(track.trackTimeMillis) / 1000);
  } else {
    await sendMusicLink(env, callback.message.chat.id, track.trackName, track.artistName, track.trackViewUrl, "apple", Number(track.trackTimeMillis) / 1000);
  }
}
async function sendText(env, chatId, text, extra = {}) {
  return telegram(env, "sendMessage", Object.assign({ chat_id: chatId, text, parse_mode: "HTML" }, extra));
}
async function sendRoninWelcome(env, chatId, group = false) {
  const caption = group
    ? "⚔️ <b>رونين وصل للمجموعة</b>\nأنا Ronin، رفيقكم للألعاب والتفاعل وإدارة المجموعة. استخدموا الأزرار بالأسفل أو /help لعرض الأوامر."
    : "⚔️ <b>أهلاً بك في Ronin</b>\nأنا رفيقك في المجموعات. لإرسال همسة: اعمل رد على رسالة العضو واكتب «همسة»، أو اكتب «همسة @username»، ثم اختر نصاً أو وسائط وأكمل الإرسال في الخاص.";
  const extra = group ? { reply_markup: RONIN_KEYBOARD } : {};
  try {
    const me = await telegram(env, "getMe", {});
    const photos = await telegram(env, "getUserProfilePhotos", { user_id: me.id, limit: 1 });
    const photo = photos.photos?.[0]?.at(-1);
    if (photo?.file_id) {
      await telegram(env, "sendPhoto", { chat_id: chatId, photo: photo.file_id, caption, parse_mode: "HTML", ...extra });
      return;
    }
  } catch (error) {
    console.warn("Ronin profile photo unavailable; using text welcome", error);
  }
  await sendText(env, chatId, caption, extra);
}
async function isChatAdmin(env, chatId, userId) {
  const member = await telegram(env, "getChatMember", { chat_id: chatId, user_id: userId });
  return member.status === "creator" || member.status === "administrator";
}
const RANKS = {
  member: { level: 0, label: "عضو" },
  ansar: { level: 20, label: "مناصر" },
  munadil: { level: 40, label: "مناضل" },
  mujahid: { level: 60, label: "مجاهد" },
  thaer: { level: 80, label: "ثائر" },
  rafiq: { level: 100, label: "رفيق" },
  admin: { level: 90, label: "إداري تيليجرام" },
  owner: { level: 110, label: "مؤسس المجموعة" }
};
async function getRank(env, chatId, userId) {
  const member = await telegram(env, "getChatMember", { chat_id: chatId, user_id: userId }).catch(() => null);
  if (member?.status === "creator") return "owner";
  if (member?.status === "administrator") return "admin";
  const row = await env.DB.prepare("SELECT role FROM group_roles WHERE chat_id=? AND user_id=?").bind(chatId,userId).first();
  return RANKS[row?.role] ? row.role : "member";
}
async function rankLevel(env, chatId, userId) {
  const rank = await getRank(env,chatId,userId);
  return RANKS[rank].level;
}
function parseModerationDuration(value) {
  const match=String(value||"").match(/^(\d{1,5})(s|m|h|d)?$/i);
  if(!match) return 3600;
  const factor=({s:1,m:60,h:3600,d:86400})[(match[2]||"m").toLowerCase()];
  return Math.min(2592000,Math.max(30,Number(match[1])*factor));
}
async function ensureMember(db, userId) {
  await db.prepare("INSERT OR IGNORE INTO members (user_id) VALUES (?)").bind(userId).run();
}
async function getMember(db, userId) {
  return db.prepare("SELECT user_id, message_count, reputation_points, profanity_violations, spam_violations FROM members WHERE user_id = ?").bind(userId).first();
}
async function getGroupMember(db, chatId, userId) {
  return db.prepare("SELECT chat_id, user_id, message_count, reputation_points FROM group_members WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).first();
}

export function getProfileLevel(points) {
  const xp = Math.max(0, Number(points) || 0);
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const currentFloor = (level - 1) ** 2 * 50;
  const nextFloor = level ** 2 * 50;
  return { level, currentXp: xp - currentFloor, nextLevelXp: nextFloor - currentFloor, remainingXp: Math.max(0, nextFloor - xp) };
}
async function ensureGroupMember(db, chatId, user) {
  await db.prepare("INSERT INTO group_members (chat_id, user_id, first_name, username) VALUES (?, ?, ?, ?) ON CONFLICT(chat_id, user_id) DO UPDATE SET first_name=excluded.first_name, username=excluded.username, last_seen_at=CURRENT_TIMESTAMP")
    .bind(chatId, user.id, user.first_name || "", user.username || null).run();
}
async function recordClean(db, userId, chatId) {
  await db.prepare("UPDATE members SET message_count = message_count + 1, reputation_points = reputation_points + 1, last_seen_at = CURRENT_TIMESTAMP WHERE user_id = ?").bind(userId).run();
  await db.prepare("UPDATE group_members SET message_count=message_count+1, reputation_points=reputation_points+1, last_seen_at=CURRENT_TIMESTAMP WHERE chat_id=? AND user_id=?").bind(chatId, userId).run();
}
async function recordViolation(db, userId, reason, chatId) {
  const column = reason === "profanity" ? "profanity_violations" : "spam_violations";
  await db.prepare("UPDATE members SET " + column + " = " + column + " + 1, reputation_points = MAX(-5000, reputation_points - 10), last_seen_at = CURRENT_TIMESTAMP WHERE user_id = ?").bind(userId).run();
  await db.prepare("UPDATE group_members SET reputation_points=MAX(-5000, reputation_points-10), last_seen_at=CURRENT_TIMESTAMP WHERE chat_id=? AND user_id=?").bind(chatId, userId).run();
}
async function logModeration(env, chat, user, reason, text) {
  if (!env.LOGS_CHAT_ID) return;
  const excerpt = String(text || "").slice(0, 400).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const name = escapeHtml([user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 80));
  await sendText(env, env.LOGS_CHAT_ID, "<b>Ronin moderation</b>\nReason: " + reason + "\nChat: " + escapeHtml(chat.title || chat.id) + "\nUser: " + name + " (<code>" + user.id + "</code>)\n<code>" + excerpt + "</code>");
}
async function maybeAutoBan(env, chatId, userId, member) {
  if (env.AUTOBAN_ENABLED !== "true") return;
  const count = Number(env.AUTOBAN_THRESHOLD || DEFAULTS.autoban);
  const rep = Number(env.AUTOBAN_REP_THRESHOLD || DEFAULTS.autobanRep);
  if (member.spam_violations >= count && member.reputation_points < rep) await telegram(env, "banChatMember", { chat_id: chatId, user_id: userId });
}
async function checkBurst(env, db, message, member) {
  if (env.BURST_ENABLED === "false" || member.reputation_points >= Number(env.BURST_REP_THRESHOLD || DEFAULTS.burstRep)) return;
  const chatId = message.chat.id;
  const seconds = Number(env.BURST_WINDOW_SECONDS || DEFAULTS.burstWindow);
  await db.prepare("DELETE FROM newcomer_events WHERE created_at < datetime('now', ?)").bind("-" + seconds + " seconds").run();
  await db.prepare("INSERT OR IGNORE INTO newcomer_events (chat_id, user_id) VALUES (?, ?)").bind(chatId, message.from.id).run();
  const result = await db.prepare("SELECT COUNT(DISTINCT user_id) AS total FROM newcomer_events WHERE chat_id = ? AND created_at >= datetime('now', ?)").bind(chatId, "-" + seconds + " seconds").first();
  if ((result && result.total || 0) < Number(env.BURST_MIN_ACCOUNTS || DEFAULTS.burstCount)) return;
  const prior = await db.prepare("SELECT chat_id FROM burst_alerts WHERE chat_id = ? AND alerted_at >= datetime('now', '-5 minutes')").bind(chatId).first();
  if (prior) return;
  await db.prepare("INSERT OR REPLACE INTO burst_alerts (chat_id, alerted_at) VALUES (?, CURRENT_TIMESTAMP)").bind(chatId).run();
  if (env.LOGS_CHAT_ID) await sendText(env, env.LOGS_CHAT_ID, "⚠️ <b>Newcomer burst detected</b>\nChat: " + escapeHtml(message.chat.title || chatId) + "\nDistinct low-reputation users: " + result.total);
  if (env.BURST_ACTION === "delete") await telegram(env, "deleteMessage", { chat_id: chatId, message_id: message.message_id });
}

const QUIZ_BANK = [
  { q: "ما عاصمة السودان؟", a: ["الخرطوم", "مدني", "بورتسودان", "كسلا"], correct: 0 },
  { q: "كم عدد أضلاع المثلث؟", a: ["2", "3", "4", "5"], correct: 1 },
  { q: "ما الكوكب المعروف بالكوكب الأحمر؟", a: ["الزهرة", "المشتري", "المريخ", "زحل"], correct: 2 },
  { q: "أي حيوان يُلقّب بسفينة الصحراء؟", a: ["الحصان", "الجمل", "الفيل", "الغزال"], correct: 1 },
  { q: "كم دقيقة في ساعتين؟", a: ["60", "90", "100", "120"], correct: 3 },
  { q: "ما أكبر محيط على الأرض؟", a: ["الأطلسي", "الهندي", "الهادئ", "المتجمد"], correct: 2 },
];
const CAR_QUIZ_BANK = [
  { q: "أي شركة تصنع سيارة كورولا؟", a: ["هوندا", "تويوتا", "نيسان", "مازدا"], correct: 1 },
  { q: "ما بلد منشأ مرسيدس-بنز؟", a: ["إيطاليا", "فرنسا", "ألمانيا", "السويد"], correct: 2 },
  { q: "أي شركة تنتج موستانغ؟", a: ["فورد", "شيفروليه", "دودج", "جيب"], correct: 0 },
  { q: "ما نوع الوقود الذي تستخدمه سيارة كهربائية بالكامل؟", a: ["ديزل", "بنزين", "كهرباء", "غاز"], correct: 2 },
  { q: "لامبورغيني شركة إيطالية أم ألمانية؟", a: ["إيطالية", "ألمانية", "يابانية", "بريطانية"], correct: 0 },
];
const RPS = ["حجر 🪨", "ورقة 📄", "مقص ✂️"];
async function createGame(env, chatId, userId, type, payload) {
  const result = await env.DB.prepare("INSERT INTO game_sessions (chat_id, creator_user_id, game_type, payload) VALUES (?, ?, ?, ?)").bind(chatId, userId, type, JSON.stringify(payload)).run();
  return result.meta.last_row_id;
}
async function registerPrivateUser(env, user) {
  if (!user || user.is_bot) return;
  await env.DB.prepare("INSERT INTO private_users (user_id, username, first_name, chat_id) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username, first_name=excluded.first_name, chat_id=excluded.chat_id, updated_at=CURRENT_TIMESTAMP")
    .bind(user.id, user.username ? user.username.toLowerCase() : null, user.first_name || "", user.id).run();
}
async function handleWhisper(env, message, text) {
  const target = message.reply_to_message?.from;
  const m = text.match(/^(?:همسة|\/whisper(?:@\w+)?|\/همسة)\s+@([A-Za-z0-9_]{5,32})\s*$/i);
  let recipient = target ? { user_id: target.id, first_name: target.first_name } :
    (m ? await env.DB.prepare("SELECT user_id, first_name FROM private_users WHERE username=?").bind(m[1].toLowerCase()).first() : null);
  if (!recipient || target?.is_bot || Number(recipient.user_id) === Number(message.from.id)) {
    await sendText(env, message.chat.id, "لإرسال همسة: اعمل رد على رسالة المستلم واكتب «همسة»، أو اكتب «همسة @username»."); return true;
  }
  try {
    const member = await telegram(env, "getChatMember", { chat_id: message.chat.id, user_id: recipient.user_id });
    if (member.status === "left" || member.status === "kicked") { await sendText(env, message.chat.id, "المستلم ليس عضواً في المجموعة."); return true; }
  } catch { await sendText(env, message.chat.id, "تعذر التحقق من المستلم."); return true; }
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  await env.DB.prepare("INSERT INTO whisper_drafts(token,chat_id,sender_user_id,recipient_user_id,status,created_at,expires_at) VALUES(?,?,?,?,'choosing',CURRENT_TIMESTAMP,datetime('now','+15 minutes'))")
    .bind(token,message.chat.id,message.from.id,recipient.user_id).run();
  await sendText(env,message.chat.id,"📨 <b>همسة إلى "+escapeHtml(recipient.first_name||"الرفيق")+"</b>\nاختر نوع الهمسة:",{reply_markup:{inline_keyboard:[[
    {text:"✍️ نص",callback_data:"whisper_type:"+token+":text"},
    {text:"🖼️ وسائط",callback_data:"whisper_type:"+token+":media"}
  ]]}});
  return true;
}
async function sendWhisperDeepLink(env,callback,token,label) {
  const me=await telegram(env,"getMe",{});
  const url="https://t.me/"+me.username+"?start=w_"+token;
  await telegram(env,"sendMessage",{
    chat_id:callback.message.chat.id,
    text:label+"\nاضغط لفتح محرر الهمسة:",
    ephemeral_message_parameters:{receiver_user_id:callback.from.id,callback_query_id:callback.id},
    reply_markup:{inline_keyboard:[[{text:"✉️ فتح المحرر",url}]]}
  });
}
function whisperMedia(message) {
  if(message.photo?.length) return ["photo",message.photo[message.photo.length-1].file_id];
  for(const k of ["video","animation","document","audio","voice","video_note","sticker"]) if(message[k]?.file_id) return [k,message[k].file_id];
  return null;
}
function serializeWhisperContent(text, media) {
  return JSON.stringify({
    version: 1,
    text: String(text || ""),
    media: media ? { type: media[0], fileId: media[1] } : null
  });
}
function parseWhisperContent(value) {
  const raw = String(value ?? "");
  try {
    const parsed = JSON.parse(raw);
    const allowedMedia = ["photo","video","animation","document","audio","voice","video_note","sticker"];
    if (parsed?.version === 1 && typeof parsed.text === "string"
      && (parsed.media === null || (allowedMedia.includes(parsed.media?.type)
        && typeof parsed.media?.fileId === "string" && parsed.media.fileId.length > 0))) {
      return { text: parsed.text, media: parsed.media };
    }
  } catch {}
  // Backward compatibility for whispers stored before the structured payload.
  return { text: raw, media: null };
}
export async function finishWhisperDraft(env,draft,message) {
  const media=whisperMedia(message), body=(message.text||message.caption||"").trim();
  if((draft.mode==="text" && (!body||media)) || (draft.mode==="media"&&!media)) {
    await sendText(env,message.chat.id,draft.mode==="text"?"أرسل نصاً فقط.":"أرسل صورة أو فيديو أو ملفاً أو صوتاً أو ملصقاً."); return true;
  }
  if(body.length > 3500) {
    await sendText(env,message.chat.id,"الهمسة طويلة جداً. اختصر النص إلى 3500 حرف كحد أقصى."); return true;
  }
  const bot=await telegram(env,"getMe",{});
  const botMember=await telegram(env,"getChatMember",{chat_id:draft.chat_id,user_id:bot.id});
  if(!["administrator","creator"].includes(botMember.status)) {
    await sendText(env,message.chat.id,"يجب أن يكون Ronin مشرفاً في المجموعة حتى يرسل الهمسات الخاصة داخلها.");
    await env.DB.prepare("UPDATE whisper_drafts SET status='failed' WHERE token=?").bind(draft.token).run(); return true;
  }

  // Claim the draft before inserting a whisper so concurrent private updates cannot
  // create multiple deliveries for the same one-time composition.
  const claimed=await env.DB.prepare(
    "UPDATE whisper_drafts SET status='sending' WHERE token=? AND sender_user_id=? AND status='composing' AND expires_at>CURRENT_TIMESTAMP"
  ).bind(draft.token,draft.sender_user_id).run();
  if(Number(claimed.meta?.changes||0)!==1) {
    await sendText(env,message.chat.id,"هذا المحرر لم يعد نشطاً أو سبق استخدامه. ابدأ همسة جديدة من المجموعة.");
    return true;
  }

  let id;
  try {
    const row=await env.DB.prepare("INSERT INTO whispers(sender_user_id,recipient_user_id,body) VALUES(?,?,?)")
      .bind(draft.sender_user_id,draft.recipient_user_id,serializeWhisperContent(body,media)).run();
    id=Number(row.meta?.last_row_id);
    if(!Number.isSafeInteger(id) || id < 1) throw new Error("Whisper insert did not return a valid id");
  } catch(error) {
    await env.DB.prepare("UPDATE whisper_drafts SET status='composing' WHERE token=? AND status='sending'")
      .bind(draft.token).run().catch(()=>null);
    throw error;
  }

  try {
    await telegram(env,"sendMessage",{
      chat_id:draft.chat_id,
      text:"📩 <b>وصلتك همسة خاصة</b>\nاضغط الزر لعرضها. لن يظهر المحتوى لبقية أعضاء المجموعة.",
      parse_mode:"HTML",
      ephemeral_message_parameters:{receiver_user_id:draft.recipient_user_id},
      reply_markup:{inline_keyboard:[[{text:"✉️ فتح الهمسة",callback_data:"whisper_open:"+id}]]}
    });
  } catch(error) {
    console.error("ephemeral whisper notification failed",error);
    await env.DB.prepare("UPDATE whispers SET status='failed' WHERE id=?").bind(id).run().catch(()=>null);
    await env.DB.prepare("UPDATE whisper_drafts SET status='failed' WHERE token=? AND status='sending'")
      .bind(draft.token).run().catch(()=>null);
    await sendText(env,message.chat.id,"تعذر إيصال تنبيه الهمسة. ابدأ همسة جديدة وحاول مجدداً.").catch(()=>null);
    return true;
  }

  await env.DB.prepare("UPDATE whisper_drafts SET status='sent' WHERE token=? AND status='sending'")
    .bind(draft.token).run().catch((error)=>console.warn("whisper draft state update failed",error));
  await sendText(env,message.chat.id,"✅ تم إرسال تنبيه الهمسة للمستلم. سيظهر المحتوى عند فتحه.")
    .catch((error)=>console.warn("whisper sender confirmation failed",error));
  return true;
}
export async function handlePrivateWhisper(env,message) {
  const text=(message.text||"").trim(),start=text.match(/^\/start\s+w_([a-f0-9]{24})$/i);
  if(start) {
    const draft=await env.DB.prepare("SELECT * FROM whisper_drafts WHERE token=? AND sender_user_id=? AND status='choosing' AND expires_at>CURRENT_TIMESTAMP").bind(start[1],message.from.id).first();
    if(!draft){await sendText(env,message.chat.id,"انتهت صلاحية محرر الهمسة. ابدأ من المجموعة مجدداً.");return true;}
    await env.DB.prepare("UPDATE whisper_drafts SET status='composing',expires_at=datetime('now','+15 minutes') WHERE token=?").bind(start[1]).run();
    await sendText(env,message.chat.id,"أرسل نص الهمسة أو الوسائط الآن. إذا اخترت الوسائط من المجموعة، أرسل الملف أو الصورة هنا.");
    return true;
  }
  const active=await env.DB.prepare(
    "SELECT * FROM whisper_drafts WHERE sender_user_id=? AND status IN ('composing','sending') AND expires_at>CURRENT_TIMESTAMP ORDER BY created_at DESC LIMIT 2"
  ).bind(message.from.id).all();
  const drafts=active.results||[];
  if(drafts.length===0)return false;
  if(drafts.length>1) {
    await env.DB.prepare("UPDATE whisper_drafts SET status='failed' WHERE sender_user_id=? AND status='composing'")
      .bind(message.from.id).run();
    await sendText(env,message.chat.id,"لديك أكثر من محرر همسة مفتوح أو عملية إرسال جارية. ألغيت المسودات المتداخلة لتجنب إرسال المحتوى إلى مستلم غير مقصود. ابدأ همسة واحدة جديدة من المجموعة.");
    return true;
  }
  if(drafts[0].status==="sending") {
    await sendText(env,message.chat.id,"هناك همسة قيد الإرسال بالفعل. انتظر تأكيدها قبل إرسال محتوى آخر.");
    return true;
  }
  return finishWhisperDraft(env,drafts[0],message);
}

async function handleNewCallback(env, callback) {
  const data = callback.data || "";
  if (data.startsWith("catalog:")) {
    const rawId = data.slice("catalog:".length);
    const id = Number(rawId);
    if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id < 1) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "اختيار غير صالح.", show_alert: true });
      return true;
    }
    const track = await env.DB.prepare(
      "SELECT id, title, artist, telegram_file_id, source_url, license_label, license_url FROM music_catalog WHERE id=?"
    ).bind(id).first();
    if (!track) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "لم يعد الملف موجوداً في الكتالوج.", show_alert: true });
      return true;
    }
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "🎵 جارٍ إرسال الملف الكامل." });
    await sendMusicCatalogTrack(env, callback.message.chat.id, track);
    return true;
  }
  if (data.startsWith("menu:")) {
    const key = data.slice(5);
    if (key === "home") await sendCategoryHome(env, callback.message.chat.id);
    else await sendCategoryCard(env, callback.message.chat.id, key);
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تم فتح القسم." });
    return true;
  }
  if (data.startsWith("deezer:")) {
    const id = data.slice(7);
    if (!/^\d{1,15}$/.test(id)) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "اختيار غير صالح.", show_alert: true });
      return true;
    }
    try {
      const response = await fetch("https://api.deezer.com/track/" + encodeURIComponent(id), {
        headers: { "accept": "application/json" },
        signal: AbortSignal.timeout(9000),
      });
      if (!response.ok) throw new Error("Deezer lookup HTTP " + response.status);
      const track = await response.json();
      if (!track.link || !isMusicPageUrl(track.link, "deezer")) throw new Error("Track link unavailable");
      await telegram(env, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: track.preview ? "🎵 جارٍ تجهيز المعاينة القصيرة." : "لا تتوفر معاينة؛ أرسلنا رابط الأغنية الكاملة.",
      });
      if (isHttpsMusicUrl(track.preview)) {
        await sendMusicAudio(env, callback.message.chat.id, track.preview, track.title, track.artist?.name, track.link, "deezer", track.duration);
      } else {
        await sendMusicLink(env, callback.message.chat.id, track.title, track.artist?.name, track.link, "deezer", track.duration);
      }
    } catch (error) {
      console.error("Deezer track lookup failed", error);
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تعذر فتح المقطع من Deezer حالياً.", show_alert: true });
    }
    return true;
  }
  if (data.startsWith("music:")) {
    const trackId = data.slice(6);
    if (!/^\d{1,15}$/.test(trackId)) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "اختيار غير صالح.", show_alert: true });
      return true;
    }
    try { await sendMusicPreview(env, callback, trackId); }
    catch (error) {
      console.error("Music preview failed", error);
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تعذر إرسال المعاينة حالياً.", show_alert: true });
    }
    return true;
  }
  if (data.startsWith("cmd:")) {
    const commandText = data.slice(4);
    const member = await getMember(env.DB, callback.from.id);
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تم." });
    if (member) await handleCommands(env, { ...callback.message, from: callback.from, text: commandText, reply_to_message: null }, member);
    return true;
  }
  if (data.startsWith("whisper_type:")) {
    const [,token,mode]=data.split(":");
    if(!/^[a-f0-9]{24}$/i.test(token)||!["text","media"].includes(mode)){await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"اختيار غير صالح.",show_alert:true});return true;}
    const draft=await env.DB.prepare("SELECT * FROM whisper_drafts WHERE token=? AND sender_user_id=? AND status='choosing' AND expires_at>CURRENT_TIMESTAMP").bind(token,callback.from.id).first();
    if(!draft){await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"انتهت صلاحية الهمسة.",show_alert:true});return true;}
    await env.DB.prepare("UPDATE whisper_drafts SET mode=? WHERE token=?").bind(mode,token).run();
    await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"افتح الخاص لإكمال الهمسة."});
    await sendWhisperDeepLink(env,callback,token,mode==="text"?"✍️ همسة نصية":"🖼️ همسة وسائط");return true;
  }
  if (data.startsWith("whisper_open:")) {
    const rawId = data.slice("whisper_open:".length);
    const id = Number(rawId);
    if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id < 1) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "معرّف الهمسة غير صالح.", show_alert: true });
      return true;
    }
    const whisper = await env.DB.prepare("SELECT * FROM whispers WHERE id=?").bind(id).first();
    if (!whisper || Number(whisper.recipient_user_id) !== Number(callback.from.id)) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "هذه الهمسة ليست لك.", show_alert: true });
      return true;
    }
    if (whisper.status === "opened") {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "سبق وفتحت الهمسة." });
      return true;
    }
    const claimed = await env.DB.prepare("UPDATE whispers SET status='opening' WHERE id=? AND status='pending'").bind(id).run();
    if (Number(claimed.meta?.changes || 0) !== 1) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "الهمسة قيد الفتح أو فُتحت بالفعل." });
      return true;
    }
    const chatId = Number(callback.message?.chat?.id);
    if (!Number.isSafeInteger(chatId)) {
      await env.DB.prepare("UPDATE whispers SET status='pending' WHERE id=? AND status='opening'").bind(id).run();
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تعذر تحديد المجموعة لفتح الهمسة.", show_alert: true });
      return true;
    }
    const content = parseWhisperContent(whisper.body);
    const callbackDelivery = {
      chat_id: chatId,
      ephemeral_message_parameters: { receiver_user_id: callback.from.id, callback_query_id: callback.id }
    };
    const laterDelivery = {
      chat_id: chatId,
      ephemeral_message_parameters: { receiver_user_id: callback.from.id }
    };
    const replyMarkup = { inline_keyboard: [[{ text: "↩️ رد على الهمسة", callback_data: "whisper_reply:" + id }]] };
    // Keep Telegram delivery separate from the D1 state commit. Once Telegram has
    // delivered the ephemeral content, a database failure must not unlock the whisper
    // for another delivery: the outcome is indeterminate and should fail closed.
    try {
      const messageText = "💌 <b>همستك:</b>\n" + escapeHtml(content.text);
      if (content.media) {
        if (content.text) {
          await telegram(env, "sendMessage", { ...callbackDelivery, text: messageText, parse_mode: "HTML" });
        }
        const methods = { photo: "sendPhoto", video: "sendVideo", animation: "sendAnimation", document: "sendDocument", audio: "sendAudio", voice: "sendVoice", video_note: "sendVideoNote", sticker: "sendSticker" };
        const mediaPayload = { ...laterDelivery, [content.media.type]: content.media.fileId, reply_markup: replyMarkup };
        if (!content.text) mediaPayload.ephemeral_message_parameters = callbackDelivery.ephemeral_message_parameters;
        await telegram(env, methods[content.media.type], mediaPayload);
      } else {
        await telegram(env, "sendMessage", { ...callbackDelivery, text: messageText, parse_mode: "HTML", reply_markup: replyMarkup });
      }
    } catch (deliveryError) {
      await env.DB.prepare("UPDATE whispers SET status='pending' WHERE id=? AND status='opening'").bind(id).run().catch(() => null);
      console.error("Whisper open delivery failed", deliveryError);
      await telegram(env, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: "تعذر فتح الهمسة. حاول مجدداً.",
        show_alert: true
      }).catch(() => null);
      return true;
    }

    let opened;
    try {
      opened = await env.DB.prepare("UPDATE whispers SET status='opened', opened_at=CURRENT_TIMESTAMP WHERE id=? AND status='opening'").bind(id).run();
    } catch (stateError) {
      console.error("Whisper was delivered but its opened state could not be saved", stateError);
      await telegram(env, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: "وصلت الهمسة، لكن تعذر حفظ حالة الفتح. لن نعيد إرسالها تلقائياً لتجنب التكرار؛ تواصل مع مشرف المجموعة.",
        show_alert: true
      }).catch(() => null);
      return true;
    }
    if (Number(opened.meta?.changes || 0) !== 1) {
      console.error("Whisper was delivered but its opened state update affected no row");
      await telegram(env, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: "وصلت الهمسة، لكن تعذر تأكيد حالتها. لن نعيد إرسالها تلقائياً؛ تواصل مع مشرف المجموعة.",
        show_alert: true
      }).catch(() => null);
      return true;
    }
    // The content is already delivered and the state is committed; a callback-answer
    // failure must not roll the whisper back and allow the recipient to receive it twice.
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "تم فتح الهمسة." }).catch((error) => {
      console.warn("Whisper callback acknowledgement failed", error);
    });
    try {
      await telegram(env, "sendMessage", {
        chat_id: chatId,
        text: "📭 تم فتح همستك من المستلم.",
        ephemeral_message_parameters: { receiver_user_id: whisper.sender_user_id }
      });
    } catch (notificationError) {
      console.warn("Whisper sender notification could not be delivered", notificationError);
    }
    return true;
  }
  if (data.startsWith("whisper_reply:")) {
    const id=Number(data.slice("whisper_reply:".length));
    const w=await env.DB.prepare("SELECT * FROM whispers WHERE id=?").bind(id).first();
    if(!w||Number(w.recipient_user_id)!==Number(callback.from.id)){await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"هذه الهمسة ليست لك.",show_alert:true});return true;}
    const token=crypto.randomUUID().replace(/-/g,"").slice(0,24);
    await env.DB.prepare("INSERT INTO whisper_drafts(token,chat_id,sender_user_id,recipient_user_id,mode,reply_to_id,status,created_at,expires_at) VALUES(?,?,?,?, 'text',?,'choosing',CURRENT_TIMESTAMP,datetime('now','+15 minutes'))")
      .bind(token,w.chat_id||callback.message.chat.id,callback.from.id,w.sender_user_id,id).run();
    await telegram(env,"answerCallbackQuery",{callback_query_id:callback.id,text:"افتح محرر الرد."});
    await sendWhisperDeepLink(env,callback,token,"↩️ اكتب ردك على الهمسة");
    return true;
  }
  if (data.startsWith("quiz:")) {
    const [, rawId, rawChoice] = data.split(":");
    const id = Number(rawId), choice = Number(rawChoice);
    const game = await env.DB.prepare("SELECT * FROM game_sessions WHERE id=?").bind(id).first();
    if (!game || game.status !== "active" || game.game_type !== "quiz") {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "انتهت هذه الجولة." });
      return true;
    }
    if (Number(game.chat_id) !== Number(callback.message.chat.id)) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "هذه الجولة لا تخص هذه المجموعة.", show_alert: true });
      return true;
    }
    const payload = JSON.parse(game.payload);
    const correct = choice === payload.correct;
    const claimed = await env.DB.prepare("UPDATE game_sessions SET status='finished', finished_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'").bind(id).run();
    if (!claimed.meta || claimed.meta.changes !== 1) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "سبقك لاعب آخر!" });
      return true;
    }
    if (correct) {
      await ensureMember(env.DB, callback.from.id);
      await ensureGroupMember(env.DB, callback.message.chat.id, callback.from);
      await env.DB.prepare("UPDATE members SET reputation_points=reputation_points+3 WHERE user_id=?").bind(callback.from.id).run();
      await env.DB.prepare("UPDATE group_members SET reputation_points=reputation_points+3 WHERE chat_id=? AND user_id=?").bind(callback.message.chat.id, callback.from.id).run();
    }
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: correct ? "إجابة صحيحة! +3 نقاط" : "إجابة خاطئة، حاول مرة أخرى في الجولة القادمة." });
    await telegram(env, "editMessageText", {
      chat_id: callback.message.chat.id, message_id: callback.message.message_id,
      text: "🧠 <b>" + escapeHtml(payload.q) + "</b>\nالإجابة الصحيحة: <b>" + escapeHtml(payload.a[payload.correct]) + "</b>\nالفائز: " + (correct ? escapeHtml(callback.from.first_name || "لاعب") : "لا أحد"),
      parse_mode: "HTML"
    });
    return true;
  }
  if (data.startsWith("rps:")) {
    const [, rawId, rawChoice] = data.split(":");
    const id = Number(rawId), choice = Number(rawChoice);
    const game = await env.DB.prepare("SELECT * FROM game_sessions WHERE id=?").bind(id).first();
    if (!game || game.status !== "active" || game.game_type !== "rps" || !Number.isInteger(choice) || choice < 0 || choice > 2) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "انتهت الجولة أو الاختيار غير صالح." });
      return true;
    }
    if (Number(game.chat_id) !== Number(callback.message.chat.id) || Number(game.creator_user_id) !== Number(callback.from.id)) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "هذه الجولة لصاحب التحدي فقط.", show_alert: true });
      return true;
    }
    const botChoice = Math.floor(Math.random() * 3);
    const outcome = choice === botChoice ? "تعادل!" : (choice - botChoice + 3) % 3 === 1 ? "فزت! +2 نقاط" : "فاز البوت هذه المرة.";
    const claimed = await env.DB.prepare("UPDATE game_sessions SET status='finished', finished_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'").bind(id).run();
    if (!claimed.meta || claimed.meta.changes !== 1) {
      await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "انتهت الجولة بالفعل." });
      return true;
    }
    if (outcome.startsWith("فزت")) {
      await ensureMember(env.DB, callback.from.id);
      await ensureGroupMember(env.DB, callback.message.chat.id, callback.from);
      await env.DB.prepare("UPDATE members SET reputation_points=reputation_points+2 WHERE user_id=?").bind(callback.from.id).run();
      await env.DB.prepare("UPDATE group_members SET reputation_points=reputation_points+2 WHERE chat_id=? AND user_id=?").bind(callback.message.chat.id, callback.from.id).run();
    }
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: outcome });
    await telegram(env, "editMessageText", {
      chat_id: callback.message.chat.id, message_id: callback.message.message_id,
      text: "✊ <b>حجر ورقة مقص</b>\nاختيارك: " + RPS[choice] + "\nاختيار البوت: " + RPS[botChoice] + "\n<b>" + outcome + "</b>",
      parse_mode: "HTML"
    });
    return true;
  }
  return false;
}

async function handleCommands(env, message, member) {
  const text = getText(message).trim();
  const firstWord = (text.split(/\s+/)[0] || "").replace(/^[/!]+/, "").replace(/@[^@]+$/, "").toLowerCase();
  const rest = text.replace(/^\S+\s*/, "").trim();
  if (/^(?:ronin|رونين)$/i.test(firstWord)) {
    if (!rest) { await sendCategoryHome(env, message.chat.id); return true; }
    const routed = await handleCommands(env, { ...message, text: rest }, member);
    if (!routed) await sendCategoryHome(env, message.chat.id);
    return true;
  }
  const aliases = {
    "music":"/music", "موسيقى":"/موسيقى", "يوت":"/يوت",
    "همسة":"/همسة", "whisper":"/whisper", "العاب":"/العاب", "ألعاب":"/العاب", "games":"/games",
    "سؤال":"/سؤال", "quiz":"/quiz", "سيارات":"/سيارات", "cars":"/cars",
    "صراحة":"/صراحة", "truth":"/truth", "هذا_ام_ذاك":"/هذا_ام_ذاك", "wyr":"/wyr",
    "عملة":"/عملة", "coin":"/coin", "حجر":"/حجر", "rps":"/rps",
    "حضور":"/حضور", "checkin":"/checkin", "ملفي":"/ملفي", "profile":"/profile",
    "المتصدرين":"/المتصدرين", "top":"/top", "مساعدة":"/مساعدة", "help":"/help",
    "القوانين":"/القوانين", "rules":"/rules", "ايدي":"/ايدي", "id":"/id",
    "رتب":"/رتب", "الرتب":"/الرتب", "بلاغ":"/بلاغ", "report":"/report",
    "ping":"/ping", "اضف_رفيق":"/اضف_رفيق", "رفع_رفيق":"/رفع_رفيق",
    "اضف_ثائر":"/اضف_ثائر", "اضف_مجاهد":"/اضف_مجاهد", "اضف_مناضل":"/اضف_مناضل",
    "اضف_مناصر":"/اضف_مناصر", "ازالة_رتبة":"/ازالة_رتبة", "رتب":"/رتب", "الرتب":"/الرتب", "همسة_مساعدة":"/همسة_مساعدة",
    "حظر":"/حظر", "ban":"/ban", "فك_الحظر":"/فك_الحظر", "unban":"/unban", "كتم":"/كتم", "mute":"/mute", "رفع":"/رفع", "unmute":"/رفع", "الغاء_كتم":"/الغاء_كتم", "تقييد":"/تقييد", "restrict":"/restrict"
  };
  const rawCommand = text.split(/\s+/)[0] || "";
  const canonical = aliases[firstWord] || normalizeCommandToken(rawCommand);
  const normalizedText = canonical + (rest ? " " + rest : "");
  const buttonCommands = {
    "🎮 الألعاب": "/العاب", "👤 ملفي": "/ملفي", "🏆 المتصدرون": "/المتصدرين",
    "🧠 سؤال": "/سؤال", "🚘 سيارات": "/سيارات", "🎭 صراحة": "/صراحة",
    "✊ حجر ورقة مقص": "/حجر", "⚖️ هذا أم ذاك": "/هذا_ام_ذاك", "🪙 رمية عملة": "/عملة",
    "📅 حضوري": "/حضور", "📜 المساعدة": "/مساعدة", "🆔 معرّفاتي": "/ايدي",
    "📩 همسة": "/whisper", "🎵 موسيقى": "/موسيقى", "📋 القوانين": "/القوانين", "🚨 بلاغ": "/بلاغ"
  };
  if (/^همسة(?:\s|$)/i.test(text) || /^\/whisper(?:@\w+)?(?:\s|$)/i.test(text) || /^\/همسة(?:\s|$)/i.test(text)) return handleWhisper(env, message, text);
  const command = buttonCommands[text] || canonical;
  const chatId = message.chat.id;
  const rankCommands = {
    "/اضف_رفيق":"rafiq", "/رفع_رفيق":"rafiq", "/اضف_ثائر":"thaer", "/اضف_مجاهد":"mujahid",
    "/اضف_مناضل":"munadil", "/اضف_مناصر":"ansar", "/ازالة_رتبة":"member"
  };
  if (Object.prototype.hasOwnProperty.call(rankCommands,command)) {
    const target=message.reply_to_message?.from;
    if(!target || target.is_bot || target.id===message.from.id) {
      await sendText(env,chatId,"استخدم الأمر بالرد على رسالة العضو المطلوب."); return true;
    }
    const actorRank=await rankLevel(env,chatId,message.from.id);
    const targetRank=await rankLevel(env,chatId,target.id);
    const next=rankCommands[command], nextLevel=RANKS[next].level;
    if(actorRank<80 || actorRank<=targetRank || actorRank<=nextLevel || (next==="rafiq" && actorRank!==110)) {
      await sendText(env,chatId,"لا تملك الصلاحية الكافية لمنح هذه الرتبة أو تعديل رتبة أعلى منك."); return true;
    }
    if(next==="member") {
      await env.DB.prepare("DELETE FROM group_roles WHERE chat_id=? AND user_id=?").bind(chatId,target.id).run();
    } else {
      await env.DB.prepare("INSERT INTO group_roles(chat_id,user_id,role,granted_by) VALUES(?,?,?,?) ON CONFLICT(chat_id,user_id) DO UPDATE SET role=excluded.role,granted_by=excluded.granted_by,updated_at=CURRENT_TIMESTAMP").bind(chatId,target.id,next,message.from.id).run();
    }
    await sendText(env,chatId,"تم تحديث رتبة <b>"+escapeHtml(target.first_name||"العضو")+"</b> إلى <b>"+RANKS[next].label+"</b>.");
    return true;
  }
  const moderation={"/حظر":"ban","/فك_الحظر":"unban","/كتم":"mute","/تقييد":"restrict","/الغاء_كتم":"unmute","/رفع":"unmute"};
  if(moderation[command]) {
    const target=message.reply_to_message?.from;
    if(!target || target.is_bot || target.id===message.from.id) {
      await sendText(env,chatId,"استخدم الأمر بالرد على رسالة العضو المطلوب."); return true;
    }
    const actor=await rankLevel(env,chatId,message.from.id);
    const targetLevel=await rankLevel(env,chatId,target.id);
    const action=moderation[command];
    const required=action==="ban"||action==="unban"?100:60;
    if(actor<required || actor<=targetLevel) {
      await sendText(env,chatId,"رتبتك لا تسمح بهذا الإجراء على هذا العضو."); return true;
    }
    const duration=parseModerationDuration(text.split(/\s+/)[1]);
    const until=Math.floor(Date.now()/1000)+duration;
    try {
      if(action==="ban") await telegram(env,"banChatMember",{chat_id:chatId,user_id:target.id});
      else if(action==="unban") await telegram(env,"unbanChatMember",{chat_id:chatId,user_id:target.id,only_if_banned:true});
      else {
        const me=await telegram(env,"getMe",{});
        const botMember=await telegram(env,"getChatMember",{chat_id:chatId,user_id:me.id});
        if(!["administrator","creator"].includes(botMember.status) || (botMember.status==="administrator" && !botMember.can_restrict_members)) throw new Error("Ronin lacks can_restrict_members");
        const permissions=action==="mute"
          ? {can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false,can_manage_topics:false,can_pin_messages:false,can_change_info:false,can_invite_users:false}
          : action==="restrict"
            ? {can_send_messages:true,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false}
            : {can_send_messages:true,can_send_audios:true,can_send_documents:true,can_send_photos:true,can_send_videos:true,can_send_video_notes:true,can_send_voice_notes:true,can_send_polls:true,can_send_other_messages:true,can_add_web_page_previews:true};
        await telegram(env,"restrictChatMember",{chat_id:chatId,user_id:target.id,permissions,use_independent_chat_permissions:true,...(action==="unmute"?{}:{until_date:until})});
      }
      const labels={ban:"حظر",unban:"فك الحظر",mute:"كتم",restrict:"تقييد",unmute:"إلغاء الكتم"};
      await sendText(env,chatId,"تم تنفيذ <b>"+labels[action]+"</b> على العضو.");
    } catch(error) {
      console.error("Ronin moderation action failed",error);
      await sendText(env, chatId, formatModerationFailureMessage(error));
    }
    return true;
  }
  if (["/ping", "!ping"].includes(command)) { await sendText(env, chatId, "Ronin is online."); return true; }
  if (["/rules", "!rules", "/правила", "/القوانين"].includes(command)) { await sendText(env, chatId, env.RULES_TEXT || "Please follow the group rules and respect other members."); return true; }
  if (["/me", "!me", "/info", "/lvl"].includes(command)) {
    await sendText(env, chatId, "<b>" + escapeHtml(message.from.first_name || "Member") + "</b>\nMessages: " + member.message_count + "\nReputation: " + member.reputation_points + "\nSpam violations: " + member.spam_violations + "\nProfanity violations: " + member.profanity_violations);
    return true;
  }
  if (["/profile", "!profile", "/بروفايل", "/ملفي", "/rank"].includes(command)) {
    const row = await env.DB.prepare("SELECT first_name, username, message_count, reputation_points FROM group_members WHERE chat_id=? AND user_id=?").bind(chatId, message.from.id).first();
    const profile = row || { first_name: message.from.first_name || "Member", username: message.from.username || null, message_count: 0, reputation_points: 0 };
    const level = getProfileLevel(profile.reputation_points);
    const politicalRank = RANKS[await getRank(env,chatId,message.from.id)]?.label || "عضو";
    const rankRow = await env.DB.prepare("SELECT COUNT(*) + 1 AS rank FROM group_members WHERE chat_id=? AND (reputation_points > ? OR (reputation_points = ? AND message_count > ?))").bind(chatId, profile.reputation_points, profile.reputation_points, profile.message_count).first();
    const badges = [];
    if (profile.message_count >= 10) badges.push("💬 متفاعل");
    if (profile.message_count >= 100) badges.push("🗣️ صوت المجموعة");
    if (profile.reputation_points >= 100) badges.push("⭐ موثوق");
    if (profile.reputation_points >= 500) badges.push("🏅 نخبة رونين");
    if (!badges.length) badges.push("🌱 عضو جديد");
    await sendText(env, chatId,
      "👤 <b>ملف العضو</b>\n<b>" + escapeHtml(profile.first_name || "Member") + "</b>" +
      (profile.username ? " · @" + escapeHtml(profile.username) : "") +
      "\nالرتبة: <b>" + politicalRank + "</b>\n🏆 المستوى: <b>" + level.level + "</b> · الترتيب: <b>#" + (rankRow?.rank || 1) + "</b>" +
      "\n⭐ السمعة: <b>" + profile.reputation_points + "</b>" +
      "\n📈 التقدم: " + level.currentXp + " / " + level.nextLevelXp + " XP" +
      "\n💬 الرسائل: " + profile.message_count +
      "\n🎖️ الشارات: " + badges.join("، "));
    return true;
  }
  if (command === "/الرتب" || command === "/رتب") {
    await sendText(env,chatId,"<b>سُلّم رتب المجموعة</b>\nرفيق — أعلى رتبة تنظيمية\nثائر — قيادة المجموعة\nمجاهد — إشراف متقدم\nمناضل — إشراف مساعد\nمناصر — رتبة مساندة\nعضو — الصلاحيات الأساسية");
    return true;
  }
  if (["/id", "!id", "/ايدي", "/معرفاتي"].includes(command)) {
    await sendText(env, chatId, "🆔 <b>معرّف المجموعة:</b> <code>" + chatId + "</code>\n<b>معرّفك:</b> <code>" + message.from.id + "</code>");
    return true;
  }
  if (["/help", "!help", "/مساعدة", "/مساعده"].includes(command)) {
    await sendCategoryHome(env, chatId);
    return true;
  }
  if (["/whisper_help", "/همسة_مساعدة"].includes(command)) {
    await sendText(env, chatId, WHISPER_HELP_TEXT);
    return true;
  }
  if (isMusicSearchCommand(command)) {
    const query = extractMusicQuery(normalizedText, buttonCommands[text]);
    try { await searchMusic(env, chatId, query); }
    catch (error) { console.error("Music search failed", error); await sendText(env, chatId, "تعذر البحث الموسيقي الآن. حاول بعد قليل."); }
    return true;
  }
  if (command === "/report" || command === "!report") {
    const target = message.reply_to_message;
    if (!target || !target.from || target.from.id === message.from.id || !env.REPORTS_CHAT_ID) {
      await sendText(env, chatId, "ردّ على رسالة العضو المراد الإبلاغ عنه. استقبال البلاغات غير مفعّل حتى تُضبط قناة البلاغات.");
      return true;
    }
    if (await isChatAdmin(env, chatId, target.from.id).catch(() => false)) { await sendText(env, chatId, "لا يمكن الإبلاغ عن مشرفي المجموعة."); return true; }
    const note = await sendText(env, env.REPORTS_CHAT_ID,
      formatReportMessage(message.chat, target.from, message.from, getText(target)),
      { reply_markup: { inline_keyboard: [[
        { text: "Delete", callback_data: "report_del|" + chatId + "|" + target.message_id + "|" + target.from.id },
        { text: "Ban + delete", callback_data: "report_ban|" + chatId + "|" + target.message_id + "|" + target.from.id },
        { text: "Dismiss", callback_data: "report_dismiss" },
      ]] } });
    await env.DB.prepare("INSERT OR IGNORE INTO reports (report_chat_id, report_message_id, source_chat_id, source_message_id, reported_user_id, reporter_user_id) VALUES (?, ?, ?, ?, ?, ?)").bind(env.REPORTS_CHAT_ID, note.message_id, chatId, target.message_id, target.from.id, message.from.id).run();
    await sendText(env, chatId, "تم إرسال البلاغ إلى المشرفين.");
    return true;
  }
  if (["/games", "!games", "/العاب", "/ألعاب"].includes(command)) {
    await sendCategoryCard(env, chatId, "games");
    return true;
  }
  if (["/quiz", "!quiz", "/سؤال", "/cars", "/سيارات"].includes(command)) {
    const bank = command === "/cars" || command === "/سيارات" ? CAR_QUIZ_BANK : QUIZ_BANK;
    const question = bank[Math.floor(Math.random() * bank.length)];
    const id = await createGame(env, chatId, message.from.id, "quiz", question);
    await sendText(env, chatId, (command === "/cars" || command === "/سيارات" ? "🚘 " : "🧠 ") + "<b>" + escapeHtml(question.q) + "</b>", {
      reply_markup: { inline_keyboard: [question.a.map((answer, index) => ({ text: answer, callback_data: "quiz:" + id + ":" + index }))] }
    });
    return true;
  }
  if (command === "/truth" || command === "!truth" || command === "/صراحة") {
    const prompts = [
      "ما أكثر قرار اتخذته وتمنيت لو فكرت فيه أكثر؟",
      "ما عادة غريبة لا يعرفها عنك معظم أصدقائك؟",
      "ما أكثر موقف محرج ما زلت تتذكره؟",
      "ما صفة فيك تحاول تغييرها؟",
      "من الشخص الذي تفهمه دون أن يتكلم؟",
      "ما شيء تتظاهر أنك لا تهتم به بينما تهتم فعلاً؟",
      "ما أكثر مجاملة بقيت في ذاكرتك؟",
      "لو استطعت الاعتذار لشخص واحد، فمن سيكون؟"
    ];
    await sendText(env, chatId, "🎭 <b>سؤال صراحة</b>\n" + escapeHtml(prompts[Math.floor(Math.random() * prompts.length)]));
    return true;
  }
  if (["/wyr", "!wyr", "/thisorthat", "/هذاامذاك", "/هذا_ام_ذاك"].includes(command)) {
    const pairs = [
      ["السفر عبر الزمن", "السفر إلى الفضاء"],
      ["قراءة الأفكار", "الاختفاء"],
      ["العيش بلا موسيقى", "العيش بلا أفلام"],
      ["معرفة المستقبل", "تغيير الماضي"],
      ["الشهرة", "الثروة"],
      ["مدينة بلا إنترنت", "غابة بلا كهرباء"],
      ["أن تكون الأذكى", "أن تكون الأكثر حظاً"],
      ["إجازة سنة كاملة", "راتب مضاعف مدى الحياة"]
    ];
    const pair = pairs[Math.floor(Math.random() * pairs.length)];
    await sendText(env, chatId, "⚖️ <b>هذا أم ذاك؟</b>\n1️⃣ " + escapeHtml(pair[0]) + "\nأم\n2️⃣ " + escapeHtml(pair[1]) + "\nاكتب اختيارك في المجموعة.");
    return true;
  }
  if (["/coin", "!coin", "/عملة"].includes(command)) {
    const side = Math.random() < 0.5 ? "🪙 صورة" : "🪙 كتابة";
    await sendText(env, chatId, "رونين رمى العملة...\n<b>" + side + "</b>");
    return true;
  }
  if (["/rps", "!rps", "/حجره", "/حجر"].includes(command)) {
    const id = await createGame(env, chatId, message.from.id, "rps", {});
    await sendText(env, chatId, "✊ <b>حجر ورقة مقص</b>\nاختر حركتك لمواجهة البوت:", {
      reply_markup: { inline_keyboard: [[
        { text: "حجر 🪨", callback_data: "rps:" + id + ":0" },
        { text: "ورقة 📄", callback_data: "rps:" + id + ":1" },
        { text: "مقص ✂️", callback_data: "rps:" + id + ":2" }
      ]] }
    });
    return true;
  }
  if (command === "/whisper" || command === "!whisper" || command === "/همسة") return handleWhisper(env, message, text);
  if (["/checkin", "!checkin", "/حضور"].includes(command)) {
    const result = await env.DB.prepare("INSERT OR IGNORE INTO daily_checkins (chat_id, user_id, checkin_date, reward) VALUES (?, ?, date('now'), 5)").bind(chatId, message.from.id).run();
    if (!result.meta || result.meta.changes === 0) {
      await sendText(env, chatId, "سجلت حضورك اليوم بالفعل. ارجع بكرة وخذ نقاطك.");
    } else {
      await ensureMember(env.DB, message.from.id);
      await ensureGroupMember(env.DB, chatId, message.from);
      await env.DB.prepare("UPDATE members SET reputation_points=reputation_points+5 WHERE user_id=?").bind(message.from.id).run();
      await env.DB.prepare("UPDATE group_members SET reputation_points=reputation_points+5 WHERE chat_id=? AND user_id=?").bind(chatId, message.from.id).run();
      await sendText(env, chatId, "☀️ تم تسجيل حضورك اليومي! حصلت على +5 نقاط.");
    }
    return true;
  }
  if (["/top", "!top", "/المتصدرين"].includes(command)) {
    const rows = await env.DB.prepare("SELECT user_id, first_name, username, reputation_points, message_count FROM group_members WHERE chat_id=? ORDER BY reputation_points DESC, message_count DESC LIMIT 10").bind(chatId).all();
    const lines = (rows.results || []).map((row, i) => (i + 1) + ". " + escapeHtml(row.first_name || (row.username ? "@" + row.username : "عضو")) + " — " + row.reputation_points + " نقطة");
    await sendText(env, chatId, "🏆 <b>أفضل 10 أعضاء</b>\n" + (lines.length ? lines.join("\n") : "لا توجد نتائج بعد."));
    return true;
  }
  if (["/ban", "!ban", "/unban", "!unban"].includes(command)) {
    if (!message.reply_to_message || !message.reply_to_message.from || !await isChatAdmin(env, chatId, message.from.id).catch(() => false)) return true;
    const targetId = message.reply_to_message.from.id;
    if (await isChatAdmin(env, chatId, targetId).catch(() => false)) { await sendText(env, chatId, "I cannot ban or unban a group administrator."); return true; }
    const method = command.endsWith("unban") ? "unbanChatMember" : "banChatMember";
    await telegram(env, method, { chat_id: chatId, user_id: targetId });
    await sendText(env, chatId, method === "banChatMember" ? "User banned." : "User unbanned.");
    return true;
  }
  return false;
}
export async function handleCallback(env, callback) {
  if (await handleNewCallback(env, callback)) return;
  const parts = (callback.data || "").split("|");
  const action = parts[0];
  if (!["report_del", "report_ban", "report_dismiss"].includes(action)) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "إجراء غير معروف." });
    return;
  }

  const reportChatId = Number(callback.message?.chat?.id);
  const reportMessageId = Number(callback.message?.message_id);
  const actorId = Number(callback.from?.id);
  if (![reportChatId, reportMessageId, actorId].every(Number.isSafeInteger)) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "بيانات البلاغ غير صالحة.", show_alert: true });
    return;
  }

  const authorized = await isChatAdmin(env, reportChatId, actorId).catch(() => false);
  if (!authorized) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "هذه العملية للمشرفين فقط.", show_alert: true });
    return;
  }

  if (action === "report_dismiss") {
    const result = await env.DB.prepare(
      "UPDATE reports SET status = 'dismissed' WHERE report_chat_id = ? AND report_message_id = ? AND status = 'open'"
    ).bind(reportChatId, reportMessageId).run();
    const updated = Number(result.meta?.changes || 0) === 1;
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: updated ? "تم تجاهل البلاغ." : "تمت معالجة البلاغ مسبقاً أو لم يعد متاحاً.",
      show_alert: !updated,
    });
    return;
  }

  const chatId = Number(parts[1]);
  const messageId = Number(parts[2]);
  const userId = Number(parts[3]);
  if (![chatId, messageId, userId].every(Number.isSafeInteger)) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: callback.id, text: "بيانات البلاغ غير صالحة.", show_alert: true });
    return;
  }

  const claimed = await env.DB.prepare(
    "UPDATE reports SET status = 'processing' WHERE report_chat_id = ? AND report_message_id = ? AND source_chat_id = ? AND source_message_id = ? AND reported_user_id = ? AND status = 'open'"
  ).bind(reportChatId, reportMessageId, chatId, messageId, userId).run();
  if (Number(claimed.meta?.changes || 0) !== 1) {
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: "تمت معالجة البلاغ مسبقاً أو لم يعد متاحاً.",
      show_alert: true,
    });
    return;
  }

  let banSucceeded = false;
  let deleteSucceeded = false;
  try {
    if (action === "report_ban") {
      await telegramConfirmed(env, "banChatMember", { chat_id: chatId, user_id: userId });
      banSucceeded = true;
    }
    await telegramConfirmed(env, "deleteMessage", { chat_id: chatId, message_id: messageId });
    deleteSucceeded = true;
    await env.DB.prepare(
      "UPDATE reports SET status = ? WHERE report_chat_id = ? AND report_message_id = ? AND status = 'processing'"
    ).bind(action === "report_ban" ? "banned" : "resolved", reportChatId, reportMessageId).run();
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: action === "report_ban" ? "تم حظر العضو وحذف رسالته." : "تم حذف الرسالة.",
    });
  } catch (error) {
    // Do not reopen a report after Telegram has confirmed the ban: retrying the
    // callback must not repeat a completed moderation action.
    const recoveryStatus = banSucceeded ? "banned" : deleteSucceeded ? "resolved" : "open";
    await env.DB.prepare(
      "UPDATE reports SET status = ? WHERE report_chat_id = ? AND report_message_id = ? AND status = 'processing'"
    ).bind(recoveryStatus, reportChatId, reportMessageId).run().catch(() => null);
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: callback.id,
      text: banSucceeded
        ? deleteSucceeded
          ? "تم حظر العضو وحذف الرسالة، لكن تعذر حفظ حالة البلاغ. لن نكرر الإجراء."
          : "تم حظر العضو، لكن تعذر حذف الرسالة. لن نكرر الحظر؛ احذف الرسالة يدوياً."
        : deleteSucceeded
          ? "حُذفت الرسالة، لكن تعذر حفظ حالة البلاغ. لن نكرر الحذف."
          : "تعذر تنفيذ الإجراء. تحقق من صلاحيات البوت وحاول مجدداً.",
      show_alert: true,
    }).catch(() => null);
    console.error("Ronin report action failed", error);
  }
}
export async function duplicateFingerprint(message) {
  if (!message) return null;
  const text = String(getText(message) || "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/\s+/gu, " ")
    .trim();
  if (/^[\/!]\S+/.test(text)) return null;

  let mediaIdentity = "";
  for (const key of ["photo", "video", "document", "audio", "voice", "video_note", "animation", "sticker"]) {
    const value = message[key];
    const item = Array.isArray(value) ? value[value.length - 1] : value;
    if (item && (item.file_unique_id || item.file_id)) {
      mediaIdentity = "media:" + key + ":" + (item.file_unique_id || item.file_id);
      break;
    }
  }
  const source = mediaIdentity || (text ? "text:" + text : "");
  if (!source) return null;

  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function isRepeatedMessage(env, message) {
  const chatId = Number(message && message.chat && message.chat.id);
  const messageId = Number(message && message.message_id);
  if (!Number.isSafeInteger(chatId) || !Number.isSafeInteger(messageId)) return false;

  const fingerprint = await duplicateFingerprint(message);
  if (!fingerprint) return false;

  // Prune old rows periodically rather than issuing a cleanup write for every message.
  if (messageId % 100 === 0) {
    await env.DB.prepare(
      "DELETE FROM duplicate_messages WHERE chat_id = ? AND created_at < datetime('now', '-1 day')"
    ).bind(chatId).run();
  }

  // One conditional UPSERT atomically claims the fingerprint for this group.
  const result = await env.DB.prepare(
    "INSERT INTO duplicate_messages (chat_id, fingerprint, message_id, created_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP) " +
    "ON CONFLICT(chat_id, fingerprint) DO UPDATE SET message_id = excluded.message_id, created_at = CURRENT_TIMESTAMP " +
    "WHERE duplicate_messages.created_at < datetime('now', '-300 seconds')"
  ).bind(chatId, fingerprint, messageId).run();
  return Number(result.meta && result.meta.changes || 0) === 0;
}
export async function handleMessage(env, message, edited = false) {
  if (!message || !isGroup(message.chat) || !isConfiguredGroup(env, message.chat.id)) return;
  if (!edited && message.new_chat_members?.length) {
    const bot = await telegram(env,"getMe",{});
    if (message.new_chat_members.some((member) => member.id === bot.id)) {
      await env.DB.prepare("INSERT INTO allowed_groups(chat_id,title,active) VALUES(?,?,1) ON CONFLICT(chat_id) DO UPDATE SET title=excluded.title,active=1,updated_at=CURRENT_TIMESTAMP").bind(message.chat.id,message.chat.title||"").run();
      await sendRoninWelcome(env,message.chat.id,true);
      return;
    }
  }
  if (!message.from || message.from.is_bot) return;
  const registered = await env.DB.prepare("SELECT chat_id FROM allowed_groups WHERE chat_id=? AND active=1").bind(message.chat.id).first();
  if (!registered) return;
  const userId = message.from.id;
  await ensureMember(env.DB, userId);
  await ensureGroupMember(env.DB, message.chat.id, message.from);
  let member = await getMember(env.DB, userId);
  if (!member) return;
  if (!edited && await handleCommands(env, message, member)) return;
  let groupMember = await getGroupMember(env.DB, message.chat.id, userId);
  if (!groupMember) return;
  const text = getText(message);
  if (!edited && !/^\//.test(text.trim()) && await isRepeatedMessage(env,message).catch(error=>{console.warn("duplicate detection failed",error);return false;})) {
    if (await isChatAdmin(env, message.chat.id, userId).catch(() => false)) {
      await recordClean(env.DB, userId, message.chat.id);
      return;
    }
    try {
      await telegramConfirmed(env, "deleteMessage", { chat_id: message.chat.id, message_id: message.message_id });
    } catch (error) {
      console.warn("duplicate message could not be deleted; moderation was skipped", error);
      await logModeration(env, message.chat, message.from, "failed to delete repeated message", text).catch(() => null);
      return;
    }
    await recordViolation(env.DB,userId,"spam",message.chat.id);
    return;
  }
  const reason = getSpamReason(text, env);
  // Reputation thresholds are group-local: progress in one group must not
  // silently grant link/media privileges in another group.
  const groupReputation = Number(groupMember.reputation_points || 0);
  const lowMedia = isMedia(message) && groupReputation < Number(env.MEDIA_REP_THRESHOLD || DEFAULTS.media);
  const lowLink = containsLink(message, text) && groupReputation < Number(env.LINK_REP_THRESHOLD || DEFAULTS.links);
  const lowEmoji = isSingleEmoji(text) && groupReputation < Number(env.SINGLE_EMOJI_REP_THRESHOLD || DEFAULTS.emoji);
  const moderationReason = reason || (lowMedia ? "media from low-reputation account" : null) || (lowLink ? "link from low-reputation account" : null) || (lowEmoji ? "single-emoji spam" : null);
  if (moderationReason) {
    if (await isChatAdmin(env, message.chat.id, userId).catch(() => false)) { if (!edited) await recordClean(env.DB, userId, message.chat.id); return; }
    try {
      await telegramConfirmed(env, "deleteMessage", { chat_id: message.chat.id, message_id: message.message_id });
    } catch (error) {
      console.warn("moderated message could not be deleted; moderation was skipped", error);
      await logModeration(env, message.chat, message.from, "failed to delete: " + moderationReason, text).catch(() => null);
      return;
    }
    await recordViolation(env.DB, userId, moderationReason === "profanity" ? "profanity" : "spam", message.chat.id);
    member = await getMember(env.DB, userId);
    groupMember = await getGroupMember(env.DB, message.chat.id, userId);
    await logModeration(env, message.chat, message.from, moderationReason, text).catch(() => null);
    if (member && groupMember) {
      // Spam violation totals remain account-wide, while the reputation gate
      // for an automatic ban is evaluated within the affected group.
      await maybeAutoBan(env, message.chat.id, userId, {
        ...member,
        reputation_points: groupMember.reputation_points,
      }).catch(() => null);
    }
    return;
  }
  if (!edited) await recordClean(env.DB, userId, message.chat.id);
  groupMember = await getGroupMember(env.DB, message.chat.id, userId);
  if (!edited && groupMember) await checkBurst(env, env.DB, message, groupMember).catch(() => null);
}
export async function processUpdate(update, env) {
  if (update.my_chat_member && isGroup(update.my_chat_member.chat)) {
    const change = update.my_chat_member;
    const status = change.new_chat_member?.status;
    const isActive = status === "member" || status === "administrator" ||
      (status === "restricted" && change.new_chat_member?.is_member === true);
    const configured = isConfiguredGroup(env, change.chat.id);
    if (isActive && configured) {
      await env.DB.prepare("INSERT INTO allowed_groups (chat_id, title, active) VALUES (?, ?, 1) ON CONFLICT(chat_id) DO UPDATE SET title=excluded.title, active=1, updated_at=CURRENT_TIMESTAMP")
        .bind(change.chat.id, change.chat.title || "").run();
      const oldStatus = change.old_chat_member?.status;
      const wasActive = oldStatus === "member" || oldStatus === "administrator" ||
        (oldStatus === "restricted" && change.old_chat_member?.is_member === true);
      if (!wasActive) await sendRoninWelcome(env, change.chat.id, true);
    } else if (status === "left" || status === "kicked" || (isActive && !configured)) {
      await env.DB.prepare("UPDATE allowed_groups SET active=0, updated_at=CURRENT_TIMESTAMP WHERE chat_id=?").bind(change.chat.id).run();
    }
  }
  if (update.message && update.message.chat && update.message.chat.type === "private") {
    await registerPrivateUser(env, update.message.from);
    const handledCatalog = await handleMusicCatalogUpload(env, update.message);
    const handledWhisper = handledCatalog || await handlePrivateWhisper(env, update.message);
    if (!handledWhisper && (update.message.text || "").trim().split(/\s+/)[0] === "/start") await sendRoninWelcome(env, update.message.chat.id, false);
  }
  if (update.message) await handleMessage(env, update.message);
  if (update.edited_message) await handleMessage(env, update.edited_message, true);
  if (update.callback_query) await handleCallback(env, update.callback_query);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ service: "ronin-cloudflare-bot", status: "ok", runtime: "workers+d1" });
    if (url.pathname === "/telegram/setup") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(request.headers.get("X-Ronin-Setup-Key") || "", env.TELEGRAM_WEBHOOK_SECRET)) return json({ error: "unauthorized" }, 401);
      if (!env.TELEGRAM_BOT_TOKEN) return json({ error: "bot_token_not_configured" }, 503);
      try {
        await telegram(env, "setWebhook", {
          url: url.origin + WEBHOOK_PATH,
          secret_token: env.TELEGRAM_WEBHOOK_SECRET,
          allowed_updates: ["message", "edited_message", "callback_query", "my_chat_member"],
          drop_pending_updates: false
        });
        const webhook = await telegram(env, "getWebhookInfo", {});
        return json({ ok: true, webhook });
      } catch (error) {
        console.error("Ronin webhook setup failed", error);
        return json({ error: "webhook_setup_failed" }, 502);
      }
    }
    if (url.pathname !== WEBHOOK_PATH) return json({ error: "not_found" }, 404);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", env.TELEGRAM_WEBHOOK_SECRET)) return json({ error: "unauthorized" }, 401);
    if (!env.DB || !env.TELEGRAM_BOT_TOKEN) return json({ error: "worker_not_configured" }, 503);
    if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
    let update;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
      update = JSON.parse(raw);
    } catch { return json({ error: "invalid_json" }, 400); }
    if (!Number.isSafeInteger(update.update_id)) return json({ error: "invalid_update_id" }, 400);
    try {
      const inserted = await env.DB.prepare("INSERT OR IGNORE INTO processed_updates (update_id, status) VALUES (?, 'processing')").bind(update.update_id).run();
      if (inserted.meta && inserted.meta.changes === 0) {
        const prior = await env.DB.prepare("SELECT status FROM processed_updates WHERE update_id = ?").bind(update.update_id).first();
        if (prior && prior.status === "done") return json({ ok: true, duplicate: true });
        return json({ error: "update_in_progress" }, 503);
      }
      await processUpdate(update, env);
      await env.DB.prepare("UPDATE processed_updates SET status = 'done', processed_at = CURRENT_TIMESTAMP WHERE update_id = ?").bind(update.update_id).run();
      return json({ ok: true });
    } catch (error) {
      await env.DB.prepare("DELETE FROM processed_updates WHERE update_id = ?").bind(update.update_id).run().catch(() => null);
      console.error("Ronin update failed", error);
      return json({ error: "processing_failed" }, 500);
    }
  },
};
