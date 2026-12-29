'use strict';

// Build a separate graph for each tab. Map links and unlock requirements never
// share the same edge list. Positive quadrant coordinates mirror around the hubs.
globalThis.AtlasLayout = (() => {
  const directions = { military:[-1,-1], arcane:[1,-1], economy:[-1,1], technology:[1,1] };
  const anchors = {
    2: [[252,76], [164,232]],
    3: [[252,67], [231,177], [118,253]],
    4: [[254,54], [253,153], [197,234], [90,265]],
    5: [[252,45], [266,139], [234,226], [147,266], [52,272]]
  };
  const column = 179, row = 163;

  // Reserve space for the widest split in each connected chain. Shared
  // descendants occupy one slot even when reached from several roots.
  function components(nodes) {
    const neighbors = new Map(nodes.map(n => [n.id, []]));
    for (const n of nodes) for (const p of n.prerequisites) {
      if (!neighbors.has(p)) continue;
      neighbors.get(p).push(n.id);
      neighbors.get(n.id).push(p);
    }
    const visited = new Set(), parts = [];
    for (const n of nodes) {
      if (visited.has(n.id)) continue;
      const ids = new Set([n.id]);
      for (const id of ids) {
        visited.add(id);
        for (const next of neighbors.get(id)) ids.add(next);
      }
      parts.push(nodes.filter(other => ids.has(other.id)));
    }
    return parts;
  }

  function build(data, era) {
    const points = new Map(), paths = [], nodes = data.nodes.filter(n => n.era === era);
    for (const f of data.fields) {
      const [sx, sy] = directions[f.id];
      function put(item, kind, x, y, radius) {
        points.set(item.id, {...item, kind, field:f.id, era, x:x*sx, y:y*sy, radius});
      }
      put(f, 'hub', 107, 104, 68);
      const groups = data.groups.filter(g => g.era === era && g.field === f.id);
      const shared = groups.find(g => g.name === '공통 시작점');
      if (shared) put(nodes.find(n => n.group === shared.id), 'research', 268, 126, 49);

      let top = 0;
      groups.filter(g => g !== shared).forEach((g, index) => {
        const [x,y] = shared ? [[409,60],[409,232]][index] : anchors[groups.length][index];
        put(g, 'category', x, y, 36);
        // The common magic root fans into two paths directly, with the
        // category circles acting as navigation on those paths.
        paths.push({from:shared ? shared.roots[0] : f.id, to:g.id, guide:true});
        const entries = nodes.filter(n => n.group === g.id);
        for (const part of components(entries)) {
          const columns = new Map();
          for (const n of part) {
            if (!columns.has(n.tier)) columns.set(n.tier, []);
            columns.get(n.tier).push(n);
          }
          const width = Math.max(...Array.from(columns.values(), ns => ns.length));
          for (const [tier, ns] of columns) {
            ns.forEach((n,i) => {
              const lane = top + (i + .5)*width/ns.length - .5;
              put(n, 'research', 397 + (tier - 1)*column, 82 + lane*row, 49);
            });
          }
          top += width;
        }
      });
      for (const n of nodes.filter(n => n.field === f.id)) {
        if (!n.prerequisites.length) {
          paths.push({from:n.group === shared?.id ? f.id : n.group, to:n.id, guide:true});
        } else {
          for (const p of n.prerequisites) {
            const via = shared?.roots.includes(p) ? n.group : null;
            paths.push({from:p, to:n.id, via});
          }
        }
      }
    }
    const conditions = data.conditionLinks
      .filter(l => points.has(l.source) && points.has(l.target) &&
        !points.get(l.target).prerequisites.includes(l.source))
      .map(l => ({from:l.source, to:l.target, type:l.type}));
    return {points, paths, conditions, nodes};
  }

  // Horizontal exits on the research rows keep the text below each disc clear.
  function curve(a,b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const spread = a.kind === 'category' && Math.abs(dy) > 140;
    // Route long first-category fans around the inner category directly below.
    if (spread && Math.abs(a.y) < 100) return [a.x,a.y,a.x+dx*.60,a.y,b.x-dx*.71,b.y,b.x,b.y];
    if (a.kind === 'research' && b.kind === 'research' && Math.abs(dy)>140) {
      return [a.x,a.y,a.x+dx*.86,a.y,b.x-dx*.86,b.y,b.x,b.y];
    }
    const turn = a.kind === 'hub' && Math.abs(dy) > Math.abs(dx);
    const x1 = a.x + dx * (spread ? .46 : turn ? 0 : .53);
    const y1 = a.y + dy * (spread ? .34 : turn ? .52 : 0);
    const x2 = b.x - dx * (spread ? .61 : turn ? 0 : .53);
    const y2 = b.y - dy * (turn ? .5 : 0);
    return [a.x,a.y,x1,y1,x2,y2,b.x,b.y];
  }
  return {build, curve};
})();
