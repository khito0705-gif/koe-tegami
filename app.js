(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const ua = navigator.userAgent;

  // LINEの中の画面では音声入力が使えないことがあるため、いつものブラウザーで開き直す。
  const here = new URL(location.href);
  if (/ Line\//.test(ua) && !here.searchParams.has("openExternalBrowser")) {
    here.searchParams.set("openExternalBrowser", "1");
    location.replace(here);
    return;
  }

  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const DRAFT = "koe-draft";
  const MAX_QUIET = 3; // 声がないまま認識がこの回数終わったら、自動で録音を終える

  let mode = "ready"; // ready | listening | done
  let saved = "";     // 確定した文章
  let heard = "";     // いま聞き取り中の言葉
  let rec = null;
  let quiet = 0;
  let stopTimer = 0;

  // ---- 文章の整え ----
  const FILLERS = /(えーっとー*|えーとー*|えっとー*|ええとー*|あのー+|あのう|うーんと)[、。\s]*/g;

  function tidy(raw) {
    const s = raw.replace(FILLERS, "").replace(/\s+/g, "").trim();
    if (!s || /[。、！？!?]$/.test(s)) return s;
    if (/(ですか|ますか|ませんか|でしょうか|ましょうか|ましたか)$/.test(s)) return s + "？";
    if (/(です|ます|ました|ません|でした|ください|でしょう|ましょう)(ね|よ|よね)?$/.test(s)) return s + "。";
    return s + "、";
  }

  const finishText = (s) => s.replace(/、$/, "");

  // ---- 表示 ----
  function show(next) {
    mode = next;
    const listening = next === "listening";
    const done = next === "done";
    $("title").textContent = listening ? "聞いています" : done ? "これでよいですか？" : "ボタンを押して、話してください";
    $("talk").hidden = $("live").hidden = done;
    $("talk").classList.toggle("on", listening);
    $("talkLabel").textContent = listening ? "話し終わり" : "話す";
    $("mic").style.display = listening ? "none" : "";
    $("done").hidden = !done;
    if (!listening) $("live").textContent = "";
  }

  function note(message) {
    $("note").textContent = message || "";
    $("note").hidden = !message;
  }

  function store(value) {
    try { sessionStorage.setItem(DRAFT, value); } catch {}
  }

  // ---- 音声認識 ----
  // 機種によって連続認識の動きが違うため、短い認識を繰り返してつなぐ。
  function listen() {
    const r = new Recognition();
    rec = r;
    heard = "";
    r.lang = "ja-JP";
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 1;

    r.onresult = (e) => {
      if (rec !== r) return;
      heard = Array.from(e.results, (x) => x[0].transcript).join("");
      $("live").textContent = saved + heard;
    };
    r.onerror = (e) => {
      if (rec !== r || e.error === "no-speech" || e.error === "aborted") return;
      const denied = e.error === "not-allowed" || e.error === "service-not-allowed";
      finish(denied
        ? "マイクが使えません。\nスマホの設定で、マイクと音声入力を「許可」にしてください。"
        : e.error === "network"
          ? "インターネットにつながっていないようです。\nもう一度押してみてください。"
          : "うまく聞き取れませんでした。\nもう一度押してみてください。");
    };
    r.onend = () => {
      if (rec !== r) return;
      quiet = heard ? 0 : quiet + 1;
      saved += tidy(heard);
      heard = "";
      if (mode !== "listening" || stopTimer || quiet >= MAX_QUIET) return finish();
      listen();
    };
    try {
      r.start();
    } catch {
      finish("うまく始められませんでした。\nもう一度押してみてください。");
    }
  }

  function begin() {
    window.speechSynthesis?.cancel();
    if (!Recognition) {
      note(/Android/.test(ua)
        ? "この画面では声の入力が使えません。\n「Chrome」で開いてください。"
        : "この画面では声の入力が使えません。\niPhoneは「Safari」、そのほかは「Chrome」で開いてください。");
      return;
    }
    note("");
    quiet = 0;
    show("listening");
    $("live").textContent = saved;
    listen();
  }

  function requestStop() {
    if (stopTimer) return;
    $("title").textContent = "文字にしています";
    // 最後の言葉が届くのを待つ。終わりの合図が来ない機種では2.5秒で切り上げる。
    stopTimer = setTimeout(() => finish(), 2500);
    try { rec?.stop(); } catch { finish(); }
  }

  function finish(message) {
    clearTimeout(stopTimer);
    stopTimer = 0;
    const r = rec;
    rec = null;
    try { r?.abort(); } catch {}
    saved = finishText(saved + tidy(heard));
    heard = "";
    note(message || (saved ? "" : "声が聞こえませんでした。\nもう一度押して、話してください。"));
    $("text").value = saved;
    store(saved);
    show(saved ? "done" : "ready");
    window.scrollTo(0, 0);
  }

  // ---- ボタン ----
  $("talk").onclick = () => (mode === "listening" ? requestStop() : begin());

  $("more").onclick = () => {
    const t = $("text").value.trim();
    saved = t && !/[。、！？!?]$/.test(t) ? t + "、" : t;
    begin();
  };

  $("text").oninput = () => {
    saved = $("text").value;
    store(saved);
  };

  function textToSend() {
    const t = $("text").value.trim();
    if (!t) note("文章がありません。\n「続きを話す」を押してください。");
    return t;
  }

  $("send").onclick = () => {
    const t = textToSend();
    if (!t) return;
    note("");
    location.href = "https://line.me/R/share?text=" + encodeURIComponent(t);
  };

  $("share").onclick = async () => {
    const t = textToSend();
    if (!t) return;
    try {
      if (navigator.share) {
        await navigator.share({ text: t });
      } else {
        await navigator.clipboard.writeText(t);
        note("文章をコピーしました。\n送りたいところに貼り付けてください。");
      }
    } catch (e) {
      if (e.name !== "AbortError") note("送れませんでした。もう一度押してください。");
    }
  };

  $("read").onclick = () => {
    const t = textToSend();
    if (!t || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t);
    u.lang = "ja-JP";
    u.rate = 0.85;
    speechSynthesis.speak(u);
  };

  $("reset").onclick = () => {
    if (!confirm("文章を消して、はじめからやり直しますか？")) return;
    window.speechSynthesis?.cancel();
    saved = "";
    store("");
    note("");
    show("ready");
  };

  // 画面を離れたら録音を終える。
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && mode === "listening") finish();
  });

  // LINEから戻ったときに文章が残るようにする。
  try { saved = sessionStorage.getItem(DRAFT) || ""; } catch {}
  $("text").value = saved;
  show(saved ? "done" : "ready");
})();
