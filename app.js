'use strict';
(() => {
  const data = window.RESEARCH_DATA;
  const $ = selector => document.querySelector(selector);
  const svg = $('#canvas'), world = $('#world'), panel = $('#detail');
  const search = $('#search'), results = $('#results'), effects = $('#show-effects');
  const tabs = [...document.querySelectorAll('[data-era]')];
  const fields = new Map(data.fields.map(f => [f.id, f]));
  const research = new Map(data.nodes.map(n => [n.id, n]));
  const children = new Map(data.nodes.map(n => [n.id, []]));
  for (const n of data.nodes) for (const p of n.prerequisites) children.get(p).push(n.id);
  const maps = new Map(), snapshots = new Map(), buttons = new Map();
  const elements = new Map(), edges = [], history = [];
  let graph, era, selected = null, activeField = null, focusReturn = null;
  let view = {x:0, y:0, z:1}, mode = 'home', size = viewport(), frame = 0, showEffects = true;
  const html = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon = id => '<svg class="icon" aria-hidden="true"><use href="#'+id+'"/></svg>';
  const clamp = z => Math.min(2.5, Math.max(.015,z));
  const mobile = () => innerWidth <= 860 || innerHeight <= 465;

  function make(tag, attrs, parent) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  }

  // Estimate full-width Korean units. Split long words into balanced chunks.
  const units = s => [...s].reduce((total,c) => total + (c === ' ' ? .3 : c.charCodeAt(0)<128 ? .56 : 1), 0);
  function wrap(text, width) {
    const lines = [];
    let current = '';
    for (let word of text.split(' ')) {
      if (current && units(current+' '+word) > width) {
        lines.push(current);
        current = '';
      }
      while (units(word) > width) {
        const length = Math.ceil(word.length / Math.ceil(units(word)/width));
        lines.push(word.slice(0,length));
        word = word.slice(length);
      }
      current = current ? current+' '+word : word;
    }
    if (current) lines.push(current);
    return lines;
  }
  const summaries = {
    '마력과의 교감':'중세 마도학 시작점',
    '최후의 한입까지':'곡식 고갈 시 1턴 유예',
    '주화의 순도 사수':['상업화폐 보유 시','세금 +1,000'],
    '관세제도 채택':['본토 외 세입 비례','세금 증가'],
    '운하 건설':['본토 외 세입 비례','세금 증가'],
    '시기 이른 전함':['전드레드노트급','전함 해금'],
    '최종진화체':['초드레드노트급','전함 해금'],
    '필요성 있는 자원 탐사':'희귀자원 발견 가능',
    '국채 발행':'중앙은행 채무 발행',
    '보급품 확보':['화기병종 화약','소모량 -50%'],
    '다자외교와 국제연합':['4개국 이상','세력 형성 가능'],
    '계약의 진실성':'종속국 세금 ‘상’ 가능',
    '은행적인 업무':['세금 +5,000','중앙은행 대출'],
    '중앙은행 신설':['중앙은행 설치','금화에서 £로 변경'],
    '의회정치 확립':'국가의 시민 해금 시 민주주의 열망 전환',
    '상설 외교':'공사관 설치',
    '만국공법 발흥':'강제 조약 체결·강요',
    '산업혁명':['본토 세입 비례 세금 ·','철강 · 연료 대폭 증가'],
    '장인들의 집합을 유도':'장인 집결 · 정치력 증가',
    '상인 조합의 형성':['상인길드 등장','대출 가능'],
    '항구 재정비':'무역에 필요'
  };
  function effectLines(n) {
    if (n.effects[0] === '미기재') return [];
    const summary = summaries[n.name] || n.effects.join(' · ');
    return Array.isArray(summary) ? summary : wrap(summary, 11.6);
  }
  function drawNode(n, parent) {
    const color = fields.get(n.field).color;
    const lines = n.kind === 'research' ? effectLines(n) : [];
    const g = make('g', {
      class:'node '+n.kind, transform:'translate('+n.x+' '+n.y+')', style:'--field:'+color,
      'data-id':n.id, role:'button', tabindex:0,
      'aria-label':[n.name,n.era,n.kind === 'research' ? n.tier+'티어' : '',...lines].filter(Boolean).join(' · ')
    }, parent);
    make('circle', {r:n.radius+5, class:'outer'}, g);
    make('circle', {r:n.radius, class:'disc'}, g);
    if (n.kind === 'hub') {
      make('use', {href:'#'+n.field,x:-17,y:-39,width:34,height:34,class:'icon'}, g);
      make('text',{y:25},g).textContent = n.name;
    } else {
      const name = wrap(n.name,5.45);
      const label = make('text',{class:'node-name'},g);
      name.forEach((s,i) => {
        const y = (i-(name.length-1)/2)*19;
        const room = 2*Math.sqrt(n.radius**2 - (Math.abs(y)+8)**2)-7;
        const font = Math.min(15, Math.floor(room/units(s)));
        make('tspan',{x:0,y:y+5,'font-size':font},label).textContent = s;
      });
      if (lines.length) {
        const quiet = ['효과 없음','비밀','미공개'].includes(n.effects[0]);
        const text = make('text',{class:'effect'+(quiet?' quiet':'')},g);
        lines.forEach((s,i) => make('tspan',{x:0,y:75+i*18},text).textContent = s);
      }
    }
    elements.set(n.id, {g, n});
  }

  function drawEdge(edge, conditional, parent) {
    const a = graph.points.get(edge.via || edge.from), b = graph.points.get(edge.to);
    const [x,y,cx,cy,dx,dy,u,v] = AtlasLayout.curve(a,b);
    const attrs = {
      d:'M'+x+','+y+' C'+cx+','+cy+' '+dx+','+dy+' '+u+','+v,
      class:conditional ? 'condition-edge '+edge.type : 'edge',
      'data-from':edge.from, 'data-to':edge.to
    };
    if (!conditional) attrs.stroke = fields.get(b.field).color;
    const g = make('path', attrs, parent);
    edges.push({g,...edge,conditional,left:Math.min(x,u),right:Math.max(x,u),top:Math.min(y,v),bottom:Math.max(y,v)});
  }

  function loadMap(next) {
    if (era === next) return;
    if (era) snapshots.set(era, {view:{...view},mode,activeField,label:$('#position-label').textContent});
    era = next;
    if (!maps.has(era)) maps.set(era, AtlasLayout.build(data,era));
    graph = maps.get(era);
    tabs.forEach(button => {
      const active = button.dataset.era === era;
      button.setAttribute('aria-selected',active);
      button.tabIndex = active ? 0 : -1;
      if (active) $('#map').setAttribute('aria-labelledby',button.id);
    });
    for (const f of data.fields) {
      const count = graph.nodes.filter(n => n.field === f.id).length;
      buttons.get(f.id).innerHTML = icon(f.id)+f.name+'<small>'+count+' 연구</small>';
    }
    $('#count').textContent = era+' · '+graph.nodes.length+'개 연구';
    elements.clear();
    edges.length = 0;
    const nodeLayer = document.createDocumentFragment(), pathLayer = document.createDocumentFragment();
    const conditionLayer = document.createDocumentFragment();
    for (const n of graph.points.values()) drawNode(n,nodeLayer);
    for (const edge of graph.paths) drawEdge(edge,false,pathLayer);
    for (const edge of graph.conditions) drawEdge(edge,true,conditionLayer);
    $('#nodes').replaceChildren(nodeLayer);
    $('#edges').replaceChildren(pathLayer);
    $('#condition-edges').replaceChildren(conditionLayer);
  }

  // Only the world transform changes on most frames. Cull whole nodes and
  // paths in map coordinates, writing style only on a visibility transition.
  function visible(item, value) {
    if (item.visible === value) return;
    item.g.style.display = value ? '' : 'none';
    item.visible = value;
  }
  function render() {
    frame = 0;
    const {x,y,z} = view;
    world.setAttribute('transform','translate('+x+' '+y+') scale('+z+')');
    const zoom = Math.round(z*100)+'%';
    if ($('#zoom').textContent !== zoom) {
      $('#zoom').textContent = zoom;
      $('#minus').disabled = z <= .015;
      $('#plus').disabled = z >= 2.5;
    }
    svg.classList.toggle('overview',z < .43);
    svg.classList.toggle('hide-effects',!showEffects || z < .8);
    effects.classList.toggle('auto-hidden',showEffects && z < .8);
    const hint = showEffects && z < .8 ? '80% 이상 확대하면 효과가 표시됩니다' : '연구 효과 표시 전환';
    if (effects.title !== hint) effects.title = hint;
    const l = -x/z, r = (size.w-x)/z, t = -y/z, b = (size.h-y)/z;
    for (const item of elements.values()) {
      const n = item.n;
      visible(item, n.x+90>l && n.x-90<r && n.y+120>t && n.y-78<b);
    }
    const showLinks = $('#show-links').checked;
    for (const edge of edges) {
      const enabled = !edge.conditional || showLinks || edge.from === selected || edge.to === selected;
      visible(edge, enabled && edge.right>=l && edge.left<=r && edge.top<=b && edge.bottom>=t);
    }
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function viewport() {return {w:svg.clientWidth, h:svg.clientHeight}}
  function middle() {
    let {w,h} = size;
    if (!panel.hidden) {
      if (mobile() && (innerHeight > 465 || innerWidth < 540)) h -= panel.offsetHeight;
      else w -= panel.offsetWidth + (mobile() ? 0 : 16);
    } else if (mobile()) h -= 56;
    return {x:w/2, y:h/2};
  }
  function center(point, z, nextMode) {
    const c = middle();
    view = {x:c.x-point.x*z, y:c.y-point.y*z, z};
    mode = nextMode;
    request();
  }
  function markField(field, title) {
    activeField = field;
    for (const [id,b] of buttons) b.setAttribute('aria-pressed',id === field);
    $('#position-label').textContent = title;
  }
  function home() {
    closeDetail(false);
    markField(null,'네 학문의 중심');
    // Keep the bottom row of effect labels above the controls at laptop sizes.
    if (mobile()) {
      const z = Math.min(1, size.w/448, (size.h-68)/392);
      center({x:0,y:0}, Math.max(.34,z), 'home');
    } else {
      const z = Math.min(1, size.w/954, Math.max(.82, (size.h-118)/618));
      center({x:0,y:20},z,'home');
    }
  }
  function fit() {
    closeDetail(false);
    markField(null,'전체 지도');
    const ps = [...graph.points.values()];
    const l = Math.min(...ps.map(n => n.x))-84, r = Math.max(...ps.map(n => n.x))+84;
    const t = Math.min(...ps.map(n => n.y))-90, b = Math.max(...ps.map(n => n.y))+90;
    const top = mobile() ? 12 : 48, bottom = mobile() ? 86 : 82;
    const z = clamp(Math.min((size.w-24)/(r-l), (size.h-top-bottom)/(b-t)));
    view = {x:size.w/2-(l+r)*z/2, y:(size.h+top-bottom)/2-(t+b)*z/2, z};
    mode = 'fit';
    request();
  }
  function focusField(id) {
    closeDetail(false);
    markField(id, fields.get(id).name+' 연구 영역');
    const p = graph.points.get(id);
    // On a phone, fit the hub and first research column in the same view.
    const z = Math.min(1, Math.max(.8, size.w/443));
    const offset = Math.min(155, size.w/(2*z)-78);
    const rise = Math.min(70,Math.max(0,(size.h-56)/(2*z)-78));
    center({x:p.x+Math.sign(p.x)*offset,y:p.y+Math.sign(p.y)*rise},z,'field');
  }
  function switchTab(next) {
    stopGesture();
    closeDetail(false);
    results.hidden = true;
    search.value = '';
    if (next === era) return;
    loadMap(next);
    const saved = snapshots.get(era);
    if (!saved || saved.mode === 'home') return home();
    if (saved.mode === 'fit') return fit();
    if (saved.mode === 'field') return focusField(saved.activeField);
    view = {...saved.view};
    mode = 'free';
    markField(saved.activeField, saved.label);
    request();
  }
  function zoomAt(x,y,factor) {
    const z = clamp(view.z*factor), ratio = z/view.z;
    view = {x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio,z};
    mode = 'free';
    request();
  }
  function zoomStep(factor) {
    const c = middle();
    zoomAt(c.x,c.y,factor);
  }

  function highlight(id) {
    if (selected === id) return;
    selected = id;
    const related = new Set();
    if (id) {
      function includeParents(key) {
        if (related.has(key)) return;
        related.add(key);
        for (const p of research.get(key).prerequisites) includeParents(p);
      }
      includeParents(id);
      for (const child of children.get(id)) related.add(child);
      for (const link of data.conditionLinks) {
        if (link.target === id) related.add(link.source);
        if (link.source === id) related.add(link.target);
      }
    }
    for (const [key,{g}] of elements) {
      g.classList.toggle('selected',key === id);
      g.classList.toggle('dim',!!id && !related.has(key));
    }
    for (const edge of edges) {
      if (edge.conditional) continue;
      const focus = related.has(edge.from) && related.has(edge.to);
      edge.g.classList.toggle('focus', focus);
      edge.g.classList.toggle('dim',!!id && !focus);
    }
    request();
  }
  function refs(ids) {
    return ids.map(id => {
      const n = research.get(id);
      return '<button class="ref-button" data-ref="'+id+'">'+html(n.name)+'<small>'+n.tier+'티어</small></button>';
    }).join('');
  }
  function unlocks(n) {
    if (!n.conditions.length) return '<p class="empty">미기재</p>';
    const linked = data.conditionLinks.filter(l => l.target === n.id).map(l => research.get(l.source));
    return '<ul>'+n.conditions.map(condition => {
      let line = html(condition);
      const origins = new Set();
      for (const source of linked) {
        if (!condition.endsWith(' 연구 완료') || !condition.includes(source.name)) continue;
        const subject = fields.get(source.field);
        const origin = source.era+' '+subject.name;
        const title = origin+' · '+source.name+' 열기';
        line = line.replace(html(source.name), '<button class="condition-ref" data-ref="'+source.id+
          '" title="'+html(title)+'" style="--ref:'+subject.color+'">'+html(source.name)+'</button>');
        if ((source.field !== n.field || source.era !== n.era) && !condition.includes(origin)) origins.add(origin);
      }
      const caption = origins.size ? '<small class="ref-origin">'+html([...origins].join(' · '))+'</small>' : '';
      return '<li>'+line+caption+'</li>';
    }).join('')+'</ul>';
  }
  const section = (label, content) => '<section class="detail-section"><h3>'+html(label)+'</h3>'+content+'</section>';
  const empty = '<p class="empty">없음</p>';
  function researchInfo(n) {
    const f = fields.get(n.field);
    const benefits = n.effects.map(s => '<p class="benefit">'+html(s)+'</p>').join('');
    return '<div class="detail-path">'+icon(f.id)+n.era+' · '+f.name+' · '+n.tier+'티어</div>'+
      '<h2>'+html(n.name)+'</h2><div class="metadata">'+html(n.category)+'</div>'+
      section('연구 효과',benefits)+section('선행 연구',refs(n.prerequisites)||empty)+
      section('특수 해금 조건',unlocks(n))+section('후속 연구',refs(children.get(n.id))||empty);
  }
  function fieldInfo(n) {
    const f = fields.get(n.field);
    const groups = data.groups.filter(g => g.era === era && (n.kind === 'hub' ? g.field === n.field : g.id === n.id));
    const growth = n.field === 'arcane' && era === '근대' ? ' · 성장' : '';
    return '<div class="detail-path">'+icon(f.id)+era+' · '+f.name+growth+'</div><h2>'+html(n.name)+'</h2>'+
      groups.map(g => section(g.name,refs(g.roots))).join('')+
      '<button class="ref-button" data-jump="'+n.id+'">이 영역으로 이동</button>';
  }
  function openDetail(id, journey = 'new') {
    const targetEra = research.get(id)?.era || era;
    if (journey === 'new') history.length = 0;
    if (journey === 'next' && panel.dataset.current) history.push({id:panel.dataset.current,era,scroll:panel.scrollTop});
    if (panel.hidden) focusReturn = document.activeElement;
    loadMap(targetEra);
    const n = graph.points.get(id);
    panel.hidden = false;
    panel.dataset.current = id;
    document.body.classList.add('details');
    panel.style.setProperty('--field',fields.get(n.field).color);
    $('#back-detail').hidden = !history.length;
    $('#detail-content').innerHTML = n.kind === 'research' ? researchInfo(n) : fieldInfo(n);
    panel.scrollTop = 0;
    highlight(n.kind === 'research' ? id : null);
    markField(n.field, fields.get(n.field).name + (n.kind === 'hub' ? '' : ' / '+n.name));
    center(n, Math.max(1,Math.min(1.35,view.z)), 'detail');
    $('#close-detail').focus({preventScroll:true});
    $('#status').textContent = n.era+' '+n.name+' 상세 정보 열림';
  }
  function closeDetail(restore = true) {
    if (panel.hidden) return;
    const n = graph.points.get(panel.dataset.current);
    panel.hidden = true;
    document.body.classList.remove('details');
    history.length = 0;
    highlight(null);
    if (mode === 'detail') center(n,view.z,'free');
    if (restore && focusReturn?.isConnected && !focusReturn.closest('[hidden]')) focusReturn.focus({preventScroll:true});
    focusReturn = null;
  }
  $('#detail-content').addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (btn?.dataset.ref) openDetail(btn.dataset.ref,'next');
    if (btn?.dataset.jump) {
      const n = graph.points.get(btn.dataset.jump);
      closeDetail(false);
      if (n.kind === 'hub') focusField(n.field);
      else {
        const group = data.groups.find(g => g.id === n.id);
        const first = graph.points.get(group.roots[0]);
        center(first,1,'free');
      }
    }
  });
  $('#back-detail').onclick = () => {
    const last = history.pop();
    if (!last) return;
    loadMap(last.era);
    openDetail(last.id,'back');
    panel.scrollTop = last.scroll;
  };
  $('#close-detail').onclick = () => closeDetail();
  for (const f of data.fields) {
    const b = document.createElement('button');
    b.className = 'field-button';
    b.dataset.field = f.id;
    b.style.setProperty('--field',f.color);
    b.onclick = () => focusField(f.id);
    $('#fields').append(b);
    buttons.set(f.id, b);
  }
  tabs.forEach((button,i) => {
    button.onclick = () => switchTab(button.dataset.era);
    button.onkeydown = e => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const next = tabs[e.key === 'Home' ? 0 : e.key === 'End' ? 1 : 1-i];
      next.focus();
      switchTab(next.dataset.era);
    };
  });
  $('#home').onclick = home;
  $('.brand').onclick = e => {e.preventDefault();home()};
  $('#fit').onclick = fit;
  $('#plus').onclick = () => zoomStep(1.25);
  $('#minus').onclick = () => zoomStep(.8);
  $('#show-links').onchange = request;
  effects.onclick = () => {
    showEffects = !showEffects;
    effects.setAttribute('aria-pressed',showEffects);
    if (showEffects && view.z < .8) $('#status').textContent = '80% 이상 확대하면 효과가 표시됩니다.';
    request();
  };
  $('#help').onclick = () => $('#help-dialog').showModal();
  $('#close-help').onclick = () => $('#help-dialog').close();

  const normalize = s => s.replace(/\s/g,'').normalize('NFC');
  function find() {
    const q = normalize(search.value);
    results.hidden = !q;
    if (!q) return;
    const rank = n => (normalize(n.name) === q ? 0 : 2) + (n.era === era ? 0 : 1);
    const matches = data.nodes.filter(n => normalize(n.name).includes(q)).sort((a,b) => rank(a)-rank(b));
    results.innerHTML = matches.map(n => '<button data-result="'+n.id+'">'+html(n.name)+
      '<small>'+n.era+' · '+fields.get(n.field).name+' · '+n.tier+'티어</small></button>').join('') ||
      '<p>일치하는 연구가 없습니다.</p>';
    results.scrollTop = 0;
  }
  function choose(b) {
    if (!b) return;
    results.hidden = true;
    search.blur();
    search.value = '';
    openDetail(b.dataset.result);
  }
  search.oninput = search.onfocus = find;
  search.onkeydown = e => {
    if (e.isComposing || results.hidden) return;
    const first = results.querySelector('button');
    if (e.key === 'ArrowDown') {e.preventDefault(); first?.focus()}
    if (e.key === 'Enter') {e.preventDefault();choose(first)}
  };
  results.onclick = e => choose(e.target.closest('[data-result]'));
  results.onkeydown = e => {
    if (e.key === 'ArrowDown') {e.preventDefault();e.target.nextElementSibling?.focus()}
    if (e.key === 'ArrowUp') {e.preventDefault();(e.target.previousElementSibling||search).focus()}
  };
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.search')) results.hidden = true;
  });
  document.addEventListener('focusin', e => {
    if (!e.target.closest('.search')) results.hidden = true;
  });

  // Pointer capture changes the click target. Remember the original circle
  // and invalidate the whole tap once any finger drags, pinches or cancels.
  const pointers = new Map();
  let gesture = null, dragged = false, tapped = null, rect;
  function local(e) {return {x:e.clientX-rect.left,y:e.clientY-rect.top}}
  function baseline() {
    const [a,b] = pointers.values();
    if (!a) {gesture = null;svg.classList.remove('dragging');return}
    if (!b) {gesture = {start:a,view:{...view}};return}
    dragged = true;
    tapped = null;
    gesture = {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),view:{...view}};
  }
  function stopGesture() {
    const active = [...pointers.keys()];
    pointers.clear();
    for (const p of active) if (svg.hasPointerCapture(p)) svg.releasePointerCapture(p);
    tapped = null;
    baseline();
  }
  svg.addEventListener('pointerdown',e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pointers.size) {
      rect = svg.getBoundingClientRect();
      dragged = false;
      tapped = e.target.closest('[data-id]')?.dataset.id;
    }
    pointers.set(e.pointerId,local(e));
    svg.setPointerCapture(e.pointerId);
    baseline();
  });
  svg.addEventListener('pointermove',e => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const p = local(e), v = gesture.view;
    pointers.set(e.pointerId,p);
    if (gesture.start) {
      const dx = p.x-gesture.start.x, dy = p.y-gesture.start.y;
      if (!dragged && Math.hypot(dx,dy) < 6) return;
      dragged = true;
      view.x = v.x+dx;
      view.y = v.y+dy;
    } else {
      const [a,b] = pointers.values();
      const z = clamp(v.z*Math.hypot(a.x-b.x,a.y-b.y)/gesture.d);
      view = {x:(a.x+b.x)/2-(gesture.x-v.x)*z/v.z, y:(a.y+b.y)/2-(gesture.y-v.y)*z/v.z, z};
    }
    if (!svg.classList.contains('dragging')) svg.classList.add('dragging');
    mode = 'free';
    request();
  });
  function end(e) {
    if (!pointers.has(e.pointerId)) return;
    const p = local(e), start = gesture?.start;
    const tap = e.type === 'pointerup' && pointers.size === 1 && !dragged && start && Math.hypot(p.x-start.x,p.y-start.y) < 6;
    const id = tapped;
    tapped = null;
    pointers.delete(e.pointerId);
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    if (!tap) dragged = true;
    baseline();
    if (tap && id) openDetail(id);
    else if (tap) closeDetail(false);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) svg.addEventListener(type,end);
  svg.addEventListener('click',e => {
    // Keyboard/assistive technology generates a click without pointer events.
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!e.detail && !dragged && id && (panel.hidden || panel.dataset.current !== id)) openDetail(id);
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const bounds = svg.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1);
    zoomAt(e.clientX-bounds.left,e.clientY-bounds.top,Math.exp(-Math.max(-120,Math.min(120,delta))*.002));
  },{passive:false});
  document.addEventListener('keydown', e => {
    if ($('#help-dialog').open || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (!results.hidden) {search.focus();results.hidden = true}
      else closeDetail();
      return;
    }
    if (e.target.matches('input,textarea')) return;
    if (e.key === '/') {e.preventDefault();search.focus();return}
    if (e.target.matches('button,a') || panel.contains(e.target)) return;
    const node = e.target.closest('[data-id]');
    if (node && (e.key === 'Enter' || e.key === ' ')) {e.preventDefault();openDetail(node.dataset.id);return}
    const shift = {ArrowLeft:[80,0],ArrowRight:[-80,0],ArrowUp:[0,80],ArrowDown:[0,-80]}[e.key];
    if (shift) {e.preventDefault();view.x+=shift[0];view.y+=shift[1];mode='free';request()}
    if (e.key === 'Home') {e.preventDefault();home()}
    if (['+','=','-'].includes(e.key)) {e.preventDefault();zoomStep(e.key === '-' ? .8 : 1.25)}
  });
  new ResizeObserver(() => {
    const next = viewport();
    if (!next.w || !next.h || (next.w === size.w && next.h === size.h)) return;
    stopGesture();
    for (const v of [view,...Array.from(snapshots.values(),s => s.view)]) {
      v.x += (next.w-size.w)/2;
      v.y += (next.h-size.h)/2;
    }
    size = next;
    if (!panel.hidden) center(graph.points.get(panel.dataset.current),view.z,'detail');
    else if (mode === 'fit') fit();
    else if (mode === 'home') home();
    else if (mode === 'field') focusField(activeField);
    else request();
  }).observe($('#map'));
  switchTab('중세');
})();
