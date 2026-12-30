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
  let restartTimer = 0;
  let typing = false; // 音声認識が使えず、キーボードのマイクで入力してもらう状態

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
    $("title").textContent = listening ? "聞いています" : done ? (typing ? "下の白いところを押してください" : "これでよいですか？") : "ボタンを押して、話してください";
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
    restartTimer = 0;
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
      // 途中まで聞き取れていれば、その文章を活かす。
      if (saved || heard) finish();
      else useKeyboard(e.error);
    };
    r.onend = () => {
      if (rec !== r) return;
      quiet = heard ? 0 : quiet + 1;
      saved += tidy(heard);
      heard = "";
      if (mode !== "listening" || stopTimer || quiet >= MAX_QUIET) return finish();
      // 続けて始めると失敗する機種があるため、少し間を置く。
      restartTimer = setTimeout(listen, 250);
    };
    try {
      r.start();
    } catch (e) {
      if (saved) finish();
      else useKeyboard(e.name);
    }
  }

  function begin() {
    window.speechSynthesis?.cancel();
    typing = false;
    if (!Recognition) return useKeyboard("unsupported");
    note("");
    quiet = 0;
    show("listening");
    $("live").textContent = saved;
    listen();
  }

  // どの機種でも送れるように、キーボードのマイクを使う方法へ切り替える。
  function useKeyboard(code) {
    typing = true;
    finish("キーボードのマイクの印を押すと、声で入力できます。\n（番号：" + code + (/ Line\//.test(ua) ? "・LINE" : "") + "）");
  }

  function requestStop() {
    if (stopTimer) return;
    if (restartTimer) return finish();
    $("title").textContent = "文字にしています";
    // 最後の言葉が届くのを待つ。終わりの合図が来ない機種では2.5秒で切り上げる。
    stopTimer = setTimeout(() => finish(), 2500);
    try { rec?.stop(); } catch { finish(); }
  }

  function finish(message) {
    clearTimeout(stopTimer);
    stopTimer = 0;
    clearTimeout(restartTimer);
    restartTimer = 0;
    const r = rec;
    rec = null;
    try { r?.abort(); } catch {}
    saved = finishText(saved + tidy(heard));
    heard = "";
    note(message || (saved ? "" : "声が聞こえませんでした。\nもう一度押して、話してください。"));
    $("text").value = saved;
    store(saved);
    show(saved || typing ? "done" : "ready");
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
    if (!t) note(typing ? "文章がありません。\n下の白いところを押して入力してください。" : "文章がありません。\n「続きを話す」を押してください。");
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
    typing = false;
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
