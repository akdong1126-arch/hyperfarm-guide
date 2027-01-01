/* ==========================================================================
   하이퍼팜 초보 가이드 — app.js
   ========================================================================== */
(function () {
  'use strict';

  var DATA = window.HF_DATA || { recipes: [], quests: [] };
  var RECIPES = DATA.recipes.slice();
  var QUESTS = DATA.quests.slice();
  RECIPES.forEach(function (r, i) { r._i = i; });

  /* ---------- 작은 도우미 ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function fmtInt(n) { return Math.floor(n + 1e-9).toLocaleString('ko-KR'); }
  function fmtDec(v) { return String(Math.round(v * 10) / 10); }
  var collator = new Intl.Collator('ko');

  /* ---------- 별 등급 ---------- */
  var STARS = [
    { label: '별 없음', sale: 0.3, eff: 0.75 },
    { label: '빈 별', sale: 1, eff: 1 },
    { label: '은별', sale: 2, eff: 1.25 },
    { label: '금별', sale: 6, eff: 1.5 },
    { label: '이리듐', sale: 40, eff: 2 }
  ];
  function priceAt(price, si) { return Math.floor(price * STARS[si].sale + 1e-9); }
  function scaleEffect(e, si) {
    var em = STARS[si].eff;
    var pct = Math.round(e[1] * em * 10) / 10;
    var capped = false;
    if (e[3] && pct > e[3]) { pct = e[3]; capped = true; }
    var mins = Math.round(e[2] * em * 10) / 10;
    return { pct: pct, mins: mins, capped: capped };
  }

  /* ---------- 조리대 ---------- */
  var TOOL_NAME = { fr: '프라이팬', pt: '냄비', gr: '그릴', fy: '튀김기' };
  var TOOL_ORDER = ['프라이팬', '냄비', '그릴', '튀김기'];
  var TOOL_KEY = { '프라이팬': 'fr', '냄비': 'pt', '그릴': 'gr', '튀김기': 'fy' };
  var TOOL_ICON = {
    fr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="12" r="5"/><path d="M15 12h6"/></svg>',
    pt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M2 9h20"/></svg>',
    gr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 10h10M7 14h10"/></svg>',
    fy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1.5 10h-11L5 8Z"/><path d="M9 8V5M15 8V5"/><path d="M7 13h10"/></svg>'
  };

  /* ======================================================================
     요리 레시피
     ====================================================================== */
  var cookState = { tool: '전체', book: '전체', sort: 'price', q: '', star: 1 };
  var toolTabs = $('toolTabs'), bookTabs = $('bookTabs'), starTabs = $('starTabs');
  var cookGrid = $('cookGrid'), cookEmpty = $('cookEmpty'), cookCount = $('cookCount');
  var cookSearch = $('cookSearch'), cookSort = $('cookSort');

  function buildCookControls() {
    var total = RECIPES.length;
    var toolHtml = '<button type="button" data-tool="전체" aria-pressed="true">전체 <small>' + total + '</small></button>';
    TOOL_ORDER.forEach(function (name) {
      var key = TOOL_KEY[name];
      var c = RECIPES.filter(function (r) { return r.tool === key; }).length;
      toolHtml += '<button type="button" data-tool="' + name + '" aria-pressed="false">' + TOOL_ICON[key] + esc(name) + ' <small>' + c + '</small></button>';
    });
    toolTabs.innerHTML = toolHtml;

    var books = [
      { key: '전체', label: '전체' },
      { key: '1권', label: '초반 추천 · 1권' },
      { key: '2권', label: '2권 (요리 15레벨)' }
    ];
    bookTabs.innerHTML = books.map(function (b) {
      var c = b.key === '전체' ? total : RECIPES.filter(function (r) { return r.book === (b.key === '1권' ? 1 : 2); }).length;
      return '<button type="button" data-book="' + b.key + '" aria-pressed="' + (b.key === cookState.book) + '">' + esc(b.label) + ' <small>' + c + '</small></button>';
    }).join('');

    starTabs.innerHTML = STARS.map(function (s, i) {
      return '<button type="button" data-star="' + i + '" aria-pressed="' + (i === cookState.star) + '">' + s.label + '<small>×' + s.sale + '</small></button>';
    }).join('');
  }

  function filteredRecipes() {
    var q = cookState.q.trim().toLowerCase();
    return RECIPES.filter(function (r) {
      if (cookState.tool !== '전체' && TOOL_NAME[r.tool] !== cookState.tool) return false;
      if (cookState.book === '1권' && r.book !== 1) return false;
      if (cookState.book === '2권' && r.book !== 2) return false;
      if (q) {
        var hay = (r.name + ' ' + r.ingText + ' ' + r.acts.join(' ') + ' ' + r.effs.map(function (e) { return e[0]; }).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function cardHTML(r, si) {
    var st = STARS[si];
    var price = priceAt(r.price, si);
    var fullMins = Math.round(r.full * st.eff * 10) / 10;
    var ings = r.ings.map(function (g) {
      return '<span class="ing">' + esc(g[0]) + ' <b>' + g[1] + '</b></span>';
    }).join('');
    var effs = r.effs.map(function (e) {
      var sc = scaleEffect(e, si);
      return '<li><span class="eff-name">' + esc(e[0]) + '</span>' +
        '<span class="eff-val' + (sc.capped ? ' capped' : '') + '">+' + fmtDec(sc.pct) + '%</span>' +
        '<em class="eff-time">' + fmtDec(sc.mins) + '분</em></li>';
    }).join('');
    return '<article class="rcard card ' + r.tool + '" tabindex="0" role="button" data-i="' + r._i + '" ' +
      'aria-label="' + esc(r.name) + ', ' + st.label + ' ' + fmtInt(price) + '골드. 자세히 보기">' +
      '<div class="rcard-top">' +
        '<span class="tool-pill ' + r.tool + '">' + TOOL_ICON[r.tool] + esc(TOOL_NAME[r.tool]) + '</span>' +
        '<span class="book-pill">' + r.book + '권</span>' +
      '</div>' +
      '<h3 class="rcard-name">' + esc(r.name) + '</h3>' +
      '<div class="rcard-price"><b>' + fmtInt(price) + '</b><span class="won">골드</span><span class="grade">' + st.label + '</span></div>' +
      '<div class="rcard-ings">' + ings + '</div>' +
      '<ul class="rcard-effs">' + effs + '</ul>' +
      '<div class="rcard-meta"><span>실패 ' + r.fail + '%</span><span>경험치 ' + r.exp + '</span><span>포만 ' + fmtDec(fullMins) + '분</span></div>' +
    '</article>';
  }

  function renderCooking() {
    var list = filteredRecipes();
    if (cookState.sort === 'price') list.sort(function (a, b) { return b.price - a.price || collator.compare(a.name, b.name); });
    else if (cookState.sort === 'fail') list.sort(function (a, b) { return a.fail - b.fail || b.price - a.price; });
    else list.sort(function (a, b) { return collator.compare(a.name, b.name); });

    var si = cookState.star;
    cookGrid.innerHTML = list.map(function (r) { return cardHTML(r, si); }).join('');
    cookGrid.hidden = list.length === 0;
    cookEmpty.hidden = list.length !== 0;
    cookCount.innerHTML = '<b>' + list.length + '</b>가지 · <b>' + STARS[si].label + '</b> 판매가 기준 · 카드를 누르면 별 등급별 가격을 볼 수 있어요';
  }

  function setPressed(container, attr, value) {
    container.querySelectorAll('button[' + attr + ']').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute(attr) === String(value) ? 'true' : 'false');
    });
  }

  toolTabs.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tool]'); if (!b) return;
    cookState.tool = b.getAttribute('data-tool');
    setPressed(toolTabs, 'data-tool', cookState.tool);
    renderCooking();
  });
  bookTabs.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-book]'); if (!b) return;
    cookState.book = b.getAttribute('data-book');
    setPressed(bookTabs, 'data-book', cookState.book);
    renderCooking();
  });
  starTabs.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-star]'); if (!b) return;
    cookState.star = parseInt(b.getAttribute('data-star'), 10);
    setPressed(starTabs, 'data-star', cookState.star);
    renderCooking();
  });
  cookSort.addEventListener('change', function () {
    cookState.sort = cookSort.value;
    renderCooking();
  });
  var searchTimer = null;
  cookSearch.addEventListener('input', function () {
    cookState.q = cookSearch.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderCooking, 70);
  });

  /* ---------- 요리 상세 dialog ---------- */
  var dialog = $('recipeDialog');
  var dialogBody = $('recipeDialogBody');

  function openRecipe(i) {
    var r = RECIPES[i]; if (!r) return;
    var si = cookState.star;
    var st = STARS[si];
    var price = priceAt(r.price, si);
    var fullMins = Math.round(r.full * st.eff * 10) / 10;

    var grades = STARS.map(function (s, k) {
      return '<div class="gcell' + (k === si ? ' on' : '') + '"><span>' + s.label + ' ×' + s.sale + '</span><b>' + fmtInt(priceAt(r.price, k)) + '</b></div>';
    }).join('');
    var ings = r.ings.map(function (g) { return '<span class="ing">' + esc(g[0]) + ' <b>' + g[1] + '</b></span>'; }).join('');
    var effs = r.effs.map(function (e) {
      var sc = scaleEffect(e, si);
      return '<li><span class="eff-name">' + esc(e[0]) + '</span><span><span class="eff-val' + (sc.capped ? ' capped' : '') + '">+' + fmtDec(sc.pct) + '%</span> <em class="eff-time">' + fmtDec(sc.mins) + '분</em></span></li>';
    }).join('');
    var bookNote = r.book === 2
      ? '토찌의 레시피북 2권 · 요리 15레벨에 열리는 퀘스트에서 받아요.'
      : '토찌의 레시피북 1권 · 요리를 배우는 메인 퀘스트에서 받아요.';

    dialogBody.innerHTML =
      '<div class="rd-head">' +
        '<div>' +
          '<div class="rd-tags"><span class="tool-pill ' + r.tool + '">' + TOOL_ICON[r.tool] + esc(TOOL_NAME[r.tool]) + '</span><span class="book-pill">레시피북 ' + r.book + '권</span></div>' +
          '<h2>' + esc(r.name) + '</h2>' +
        '</div>' +
        '<button type="button" class="rd-close" id="rdClose" aria-label="닫기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '</div>' +
      '<div class="rd-price"><small>' + st.label + ' 판매가</small><b>' + fmtInt(price) + '</b><span>골드</span></div>' +
      '<div class="rd-block"><h3>별 등급별 판매가</h3><div class="rd-grid">' + grades + '</div></div>' +
      '<div class="rd-block"><h3>재료</h3><div class="rd-ings">' + ings + '</div></div>' +
      '<div class="rd-block"><h3>' + st.label + ' 기준 효과</h3><ul class="rd-effs">' + effs + '</ul></div>' +
      '<div class="rd-block"><h3>한눈에</h3><dl class="rd-kv">' +
        '<div><dt>조리대</dt><dd>' + esc(TOOL_NAME[r.tool]) + '</dd></div>' +
        '<div><dt>실패 확률</dt><dd>' + r.fail + '%</dd></div>' +
        '<div><dt>경험치</dt><dd>' + r.exp + '</dd></div>' +
        '<div><dt>포만</dt><dd>' + fmtDec(fullMins) + '분</dd></div>' +
        '<div><dt>조리 시간</dt><dd>손 7초 · 연속 16초</dd></div>' +
        '<div><dt>에너지</dt><dd>1 (연속 요리도 1)</dd></div>' +
      '</dl></div>' +
      '<p class="rd-note">' + esc(bookNote) + ' 요리 레벨과 상관없이 책을 읽으면 바로 만들 수 있어요. 채집 요리 버프는 상한이 있으면 ' +
      '<b>상한</b>으로 표시해요.</p>';

    dialog.showModal();
  }

  cookGrid.addEventListener('click', function (e) {
    var card = e.target.closest('[data-i]'); if (!card) return;
    openRecipe(parseInt(card.getAttribute('data-i'), 10));
  });
  cookGrid.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var card = e.target.closest('[data-i]'); if (!card) return;
    e.preventDefault();
    openRecipe(parseInt(card.getAttribute('data-i'), 10));
  });
  dialog.addEventListener('click', function (e) {
    if (e.target === dialog || (e.target.closest && e.target.closest('#rdClose'))) dialog.close();
  });

  /* ======================================================================
     메인 퀘스트 32편
     ====================================================================== */
  var QKEY = 'hfguide.quests.v1';
  var DEFAULT_DONE_MAX = 7;
  var qDone = {};
  var questList = $('questList');
  var nextQuestCard = $('nextQuestCard');

  var PHASES = [
    { from: 1, to: 5, title: '하이퍼팜으로 — 첫 입주 준비' },
    { from: 6, to: 7, title: '정착 — 주민등록과 입주' },
    { from: 8, to: 15, title: '숙련도 알아보기 — 농사·채집·낚시·요리·제작' },
    { from: 16, to: 20, title: '내 섬 둘러보기와 라이딩' },
    { from: 21, to: 25, title: '부탁과 소원, 인챈트' },
    { from: 26, to: 28, title: '도구 강화와 섬 활동 상점' },
    { from: 29, to: 32, title: '섬 키우기, 에너지, 온천' }
  ];

  function defaultQuests() {
    var out = {};
    QUESTS.forEach(function (q) { out[q.num] = q.num <= DEFAULT_DONE_MAX; });
    return out;
  }
  function loadQuests() {
    try {
      var raw = localStorage.getItem(QKEY);
      if (raw !== null) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          var out = {};
          QUESTS.forEach(function (q) { out[q.num] = arr.indexOf(q.num) >= 0; });
          return out;
        }
      }
    } catch (e) {}
    return defaultQuests();
  }
  function saveQuests() {
    try {
      var arr = QUESTS.filter(function (q) { return qDone[q.num]; }).map(function (q) { return q.num; });
      localStorage.setItem(QKEY, JSON.stringify(arr));
    } catch (e) {}
  }

  function shortTitle(q) {
    var t = q.title, i = t.lastIndexOf(': ');
    return i >= 0 ? t.slice(i + 2) : t;
  }
  function questHeadline(q) {
    if (q.giver === '자동 시작') return shortTitle(q);
    var g = q.giver.replace(/\s*\(보고.*\)$/, '');
    return g + ': ' + shortTitle(q);
  }
  function unlocksOf(q) {
    var key = shortTitle(q);
    var out = [];
    QUESTS.forEach(function (x) {
      if (x.num > q.num && x.need.indexOf(key) >= 0) out.push(shortTitle(x));
    });
    return out;
  }

  function renderNextCard(next, doneCount, pct) {
    var total = QUESTS.length;
    if (!next) {
      nextQuestCard.innerHTML =
        '<p class="next-kicker">메인 32편 완주!<span>' + total + ' / ' + total + '</span></p>' +
        '<h2>메인 퀘스트는 다 끝냈어요</h2>' +
        '<p class="next-who">이제 /목표 200개, 일반 퀘스트, 일일·주간 퀘스트로 이어가세요.</p>' +
        '<div class="next-actions"><a class="next-link" href="#quests">로드맵에서 보기</a></div>' +
        '<div class="next-progress"><div class="np-bar"><i style="width:100%"></i></div><small>' + total + ' / ' + total + ' 완료</small></div>';
      return;
    }
    var un = unlocksOf(next);
    var unlockText = un.length
      ? un.slice(0, 4).map(esc).join(' · ') + (un.length > 4 ? ' 외 ' + (un.length - 4) + '개' : '')
      : '다음 메인 퀘스트가 이어져요';
    var whoLine = next.giver === '자동 시작'
      ? '접속하면 저절로 시작되는 퀘스트예요.'
      : next.giver.replace(/\s*\(보고.*\)$/, '') + '에게 말을 걸어요.';
    var giverText = next.giver === '자동 시작' ? '저절로 시작' : next.giver;
    nextQuestCard.innerHTML =
      '<p class="next-kicker">지금 할 메인 퀘스트<span>' + doneCount + ' / ' + total + '</span></p>' +
      '<h2>' + esc(questHeadline(next)) + '</h2>' +
      '<p class="next-who">' + esc(whoLine) + '</p>' +
      '<dl class="next-meta">' +
        '<div><dt>번호</dt><dd>' + next.num + '번 · ' + esc(next.chapter) + '</dd></div>' +
        '<div><dt>주는 사람</dt><dd>' + esc(giverText) + '</dd></div>' +
        '<div><dt>여는 조건</dt><dd>' + esc(next.need) + '</dd></div>' +
        '<div><dt>보상</dt><dd><b>' + esc(next.reward) + '</b></dd></div>' +
        '<div><dt>끝나면</dt><dd>' + unlockText + '</dd></div>' +
      '</dl>' +
      '<div class="next-actions">' +
        '<button type="button" class="btn-gold" id="nextDoneBtn">완료했어요 · 다음 퀘스트</button>' +
        '<a class="next-link" href="#quests">로드맵에서 보기</a>' +
      '</div>' +
      '<div class="next-progress"><div class="np-bar"><i style="width:' + pct + '%"></i></div><small>' + doneCount + ' / ' + total + ' 완료</small></div>';

    var btn = $('nextDoneBtn');
    if (btn) btn.addEventListener('click', function () {
      qDone[next.num] = true;
      saveQuests();
      renderQuests();
    });
  }

  function questRowHTML(q, isNext) {
    var d = !!qDone[q.num];
    var giver = q.giver === '자동 시작' ? '자동 시작' : q.giver.replace(/\s*\(보고.*\)$/, '');
    return '<button type="button" class="qrow card' + (d ? ' done' : '') + (isNext ? ' next' : '') + '" data-num="' + q.num + '" aria-pressed="' + d + '">' +
      '<span class="qcheck" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>' +
      '<span class="qmain">' +
        '<span class="qtop"><i class="qnum">' + q.num + '</i><b class="qtitle">' + esc(q.title) + '</b></span>' +
        '<span class="qmeta"><span class="qwho">' + esc(giver) + '</span>여는 조건: ' + esc(q.need) + '</span>' +
        '<span class="qreward">보상 · ' + esc(q.reward) + '</span>' +
      '</span>' +
      (isNext ? '<span class="qnow">다음</span>' : '') +
    '</button>';
  }

  function renderQuests() {
    var total = QUESTS.length;
    var doneCount = 0, next = null;
    QUESTS.forEach(function (q) {
      if (qDone[q.num]) doneCount++;
      else if (!next) next = q;
    });
    var pct = Math.round(doneCount / total * 100);
    $('qDone').textContent = doneCount;
    $('qPct').textContent = pct + '%';
    $('qBar').style.width = pct + '%';

    renderNextCard(next, doneCount, pct);

    questList.innerHTML = PHASES.map(function (ph) {
      var rows = QUESTS.filter(function (q) { return q.num >= ph.from && q.num <= ph.to; }).map(function (q) {
        return questRowHTML(q, next && next.num === q.num);
      }).join('');
      return '<section class="qphase" aria-label="' + ph.from + '번부터 ' + ph.to + '번">' +
        '<div class="qphase-head"><span class="qphase-range">' + ph.from + '–' + ph.to + '</span><h3>' + esc(ph.title) + '</h3></div>' +
        '<div class="qphase-grid">' + rows + '</div>' +
      '</section>';
    }).join('');
  }

  questList.addEventListener('click', function (e) {
    var row = e.target.closest('.qrow'); if (!row) return;
    var num = parseInt(row.getAttribute('data-num'), 10);
    qDone[num] = !qDone[num];
    saveQuests();
    renderQuests();
    var again = questList.querySelector('.qrow[data-num="' + num + '"]');
    if (again) again.focus();
  });
  $('qResetBtn').addEventListener('click', function () {
    QUESTS.forEach(function (q) { qDone[q.num] = false; });
    saveQuests();
    renderQuests();
  });
  $('qDefaultBtn').addEventListener('click', function () {
    try { localStorage.removeItem(QKEY); } catch (e) {}
    qDone = defaultQuests();
    renderQuests();
  });

  /* ======================================================================
     별 등급 & 판매가 계산기
     ====================================================================== */
  var calcStar = 1;
  var calcPrice = $('calcPrice');
  var calcStars = $('calcStars');
  var calcPresets = $('calcPresets');
  var calcGrade = $('calcGrade'), calcNum = $('calcNum'), calcSub = $('calcSub'), calcGrades = $('calcGrades');

  calcStars.innerHTML = STARS.map(function (s, i) {
    return '<button type="button" data-cstar="' + i + '" aria-pressed="' + (i === calcStar) + '">' + s.label + '<small>×' + s.sale + '</small></button>';
  }).join('');

  function renderCalc() {
    var raw = parseFloat(calcPrice.value);
    var base = isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
    var si = calcStar;
    var st = STARS[si];
    calcGrade.textContent = st.label + ' 판매가';
    calcNum.textContent = fmtInt(priceAt(base, si));
    calcSub.textContent = '빈 별 ' + fmtInt(base) + '골드 × ' + st.sale + ' · 효과·시간·포만 × ' + st.eff;

    calcGrades.innerHTML = STARS.map(function (s, k) {
      return '<div class="grade-cell' + (k === si ? ' on' : '') + '"><span>' + s.label + ' · ×' + s.sale + '</span><b>' + fmtInt(priceAt(base, k)) + '</b><em>효과·시간·포만 ×' + s.eff + '</em></div>';
    }).join('');

    calcPresets.querySelectorAll('.preset').forEach(function (b) {
      var v = parseInt(b.getAttribute('data-v'), 10);
      b.setAttribute('aria-pressed', v === base ? 'true' : 'false');
    });
    setPressed(calcStars, 'data-cstar', si);
  }

  calcPrice.addEventListener('input', renderCalc);
  calcStars.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-cstar]'); if (!b) return;
    calcStar = parseInt(b.getAttribute('data-cstar'), 10);
    renderCalc();
  });
  calcPresets.addEventListener('click', function (e) {
    var b = e.target.closest('.preset'); if (!b) return;
    calcPrice.value = b.getAttribute('data-v');
    renderCalc();
  });

  /* ---------- nav active state ---------- */
  if ('IntersectionObserver' in window) {
    var navEl = document.querySelector('.nav');
    var navLinks = {};
    var activeId = null;
    document.querySelectorAll('.nav a').forEach(function (a) { navLinks[a.getAttribute('href').slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting || activeId === en.target.id) return;
        activeId = en.target.id;
        Object.keys(navLinks).forEach(function (k) {
          navLinks[k].classList.toggle('active', k === en.target.id);
        });
        if (navEl && navEl.scrollWidth > navEl.clientWidth + 4) {
          var a = navLinks[en.target.id];
          if (a) {
            var r = a.getBoundingClientRect(), nr = navEl.getBoundingClientRect();
            if (r.left < nr.left || r.right > nr.right) {
              navEl.scrollTo({ left: navEl.scrollLeft + (r.left - nr.left) - 24, behavior: 'smooth' });
            }
          }
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });
    document.querySelectorAll('main section[id]').forEach(function (s) { io.observe(s); });
  }

  /* ---------- 시작 ---------- */
  buildCookControls();
  renderCooking();
  qDone = loadQuests();
  renderQuests();
  renderCalc();
})();
