/* ============================================================
 * 言出法随 · Wordiverse —— lore.js
 * 中文文案与词感系统：
 *   句子里的关键字（火 / 水 / 冰 / 花木 / 风 …）会真实地
 *   影响宇宙的面貌 —— 这就是「言出法随」。
 * ============================================================ */
'use strict';

/* ---------- 词感：从句子里读出倾向 ---------- */
const WORD_FEEL = [
  { key: 'fire',   chars: '火焰炎熔灼烬燎燃燥烽', weight: 1.6 },
  { key: 'water',  chars: '水海江湖雨潮汐浪溪雨', weight: 1.6 },
  { key: 'ice',    chars: '冰雪霜寒冬凛冻梅',     weight: 1.5 },
  { key: 'life',   chars: '花草木林春叶果生栖',   weight: 1.7 },
  { key: 'desert', chars: '风沙尘漠丘',           weight: 1.3 },
  { key: 'gas',    chars: '云天雾霞霄虹',         weight: 1.2 },
  { key: 'rocky',  chars: '山岩石峰谷',           weight: 1.2 },
  { key: 'dark',   chars: '夜暗幽影寂梦眠',       weight: 1.2 },
  { key: 'bright', chars: '光明星昼曦辉',         weight: 1.2 },
  { key: 'love',   chars: '爱恋思恋念暖',         weight: 1.4 },
  { key: 'time',   chars: '时间岁月年史久',       weight: 1.2 },
];

function readWordFeel(sentence) {
  const feel = { _raw: sentence };
  for (const f of WORD_FEEL) feel[f.key] = 0;
  for (const ch of sentence) {
    for (const f of WORD_FEEL) {
      if (f.chars.indexOf(ch) >= 0) feel[f.key] += f.weight;
    }
  }
  return feel;
}

/* ---------- 恒星 ---------- */
const STAR_CLASSES = [
  { cls: 'M', label: '红矮星', color: '#ff8f5e', corona: '#ff5a3c', temp: 3200, w: 2.4,
    epithets: ['暗巷的炉火', '耐心的守夜人', '最后一根火柴'] },
  { cls: 'K', label: '橙矮星', color: '#ffb36b', corona: '#ff7a45', temp: 4600, w: 2.6,
    epithets: ['温吞的旅人', '慢炖光的厨师', '傍晚的炉膛'] },
  { cls: 'G', label: '黄矮星', color: '#ffe29a', corona: '#ffb44d', temp: 5800, w: 2.4,
    epithets: ['标准的明灯', '众行星的钟摆', '太阳的远亲'] },
  { cls: 'F', label: '黄白星', color: '#fff3c8', corona: '#ffdd88', temp: 6800, w: 1.4,
    epithets: ['早春的日光', '偏白的织线', '急性的灯芯'] },
  { cls: 'A', label: '白星',   color: '#e8efff', corona: '#9db8ff', temp: 9000, w: 0.9,
    epithets: ['冷的银铃', '蒸馏过的月光', '结霜的琴弦'] },
  { cls: 'B', label: '蓝白巨星', color: '#b9ccff', corona: '#6f8fff', temp: 15000, w: 0.5,
    epithets: ['短暂的烈焰', '燃烧过快的少年', '蓝得近乎冷酷'] },
];

function pickStarClass(rng, feel) {
  let total = 0;
  const ws = STAR_CLASSES.map(c => {
    let w = c.w;
    if (feel.bright) w *= c.temp > 6000 ? 1.6 : 0.8;
    if (feel.dark)   w *= c.temp < 5000 ? 1.6 : 0.7;
    if (feel.fire)   w *= c.temp < 6000 ? 1.3 : 0.9;
    total += w; return w;
  });
  let r = rng.range(0, total);
  for (let i = 0; i < STAR_CLASSES.length; i++) {
    r -= ws[i];
    if (r <= 0) return STAR_CLASSES[i];
  }
  return STAR_CLASSES[2];
}

const STAR_NAMES = ['烛阴', '昭明', '玄枢', '朔光', '长晷', '荧庭', '悬照', '曝野', '沉璧', '鸣镝', '垂纶', '空青', '拾焰', '衔烛', '拂晓', '停云', '坠露', '衍光', '抱朴', '枢光'];

function starName(rng, cls, feel) {
  let pool = STAR_NAMES.slice();
  if (feel.fire) pool = pool.concat(['灼野', '燎原', '炉心']);
  if (feel.ice)  pool = pool.concat(['霜烛', '寒枢', '凛照']);
  if (feel.water) pool = pool.concat(['沧曦', '汐灯']);
  const name = rng.pick(pool);
  const epi = rng.pick(cls.epithets);
  return { name, epithet: epi, full: `${name} · ${epi}` };
}

/* ---------- 行星类型 ---------- */
const PLANET_TYPES = {
  lava: {
    label: '熔岩星', zone: 'inner', size: [9, 15], moons: [0, 1], hab: 2, danger: 9,
    low: '#2a1410', high: '#7a2c12', accent: '#ff9a3c', atmo: '#ff6a2a',
    names: ['烬', '焰', '灼', '炎', '燎', '曜'],
    poems: [
      '熔金在裂谷里写下滚烫的判词，而风不敢替它署名。',
      '昼与夜在此地同温，裂缝里睡着未署名的火。',
      '它把心跳调成了熔点，安静得像一场漫长的纵火。',
      '铁色的河在赤原上流亡，把每一块岩石都认作故乡。',
    ],
  },
  rocky: {
    label: '岩质星', zone: 'any', size: [8, 15], moons: [0, 2], hab: 4, danger: 4,
    low: '#3b3a44', high: '#8f8579', accent: '#c8bfae', atmo: '#9aa4b8',
    names: ['岩', '磐', '岫', '砾', '峻', '屹'],
    poems: [
      '环形山收藏了十万年的落雪与流星，无人签收。',
      '风在高原上磨它的笔，把山脉写成未完成的草稿。',
      '石头在此处学会了沉默，替所有访客保管足迹。',
      '它把皱纹全部留给了地表，把年轻留给了星空。',
    ],
  },
  desert: {
    label: '荒漠星', zone: 'any', size: [9, 16], moons: [0, 2], hab: 3, danger: 6,
    low: '#6b4426', high: '#c98d4f', accent: '#e8c48a', atmo: '#d8a05f',
    names: ['砂', '漠', '丘', '垣', '烽', '金'],
    poems: [
      '沙丘每天挪动一寸，把旧年的脚印还给风。',
      '这里的黄昏格外长，仿佛落日也在留恋什么。',
      '它用整个星球学会了等待，等一场不一定会来的雨。',
      '风把山脉磨成沙，又把沙堆成临时的山。',
    ],
  },
  ocean: {
    label: '海洋星', zone: 'hab', size: [10, 17], moons: [0, 2], hab: 8, danger: 3,
    low: '#0c2d52', high: '#1f6fa8', accent: '#8fd4e8', atmo: '#5fb8e8',
    names: ['澜', '汐', '沧', '溟', '泓', '湛'],
    poems: [
      '整颗星是一滴不肯落下的泪，悬在它的轨道上。',
      '潮汐跟着月亮走，像被反复修改的韵脚。',
      '深海压住了所有回声，只放星光潜入。',
      '云在它怀里练习倒影，一练就是一个纪元。',
    ],
  },
  life: {
    label: '翠绿星', zone: 'hab', size: [10, 17], moons: [0, 2], hab: 10, danger: 2,
    low: '#1c4a2e', high: '#6fae5c', accent: '#d8e8a8', atmo: '#7fd0b0',
    names: ['芜', '蘅', '芷', '苒', '蔚', '禾'],
    poems: [
      '叶脉里流动的电流，正试图翻译恒星的来信。',
      '潮水每天上岸两次，递交海洋写给陆地的信。',
      '所有的绿都在朝着光生长，像一场缓慢的合唱。',
      '风把种子念给土壤听，土壤回赠了一整个春天。',
    ],
  },
  gas: {
    label: '气态巨星', zone: 'any', size: [20, 30], moons: [1, 4], hab: 0, danger: 7,
    low: '#7a5a3a', high: '#d8b88a', accent: '#f0dcbe', atmo: '#e8c8a0',
    names: ['云', '霄', '涡', '飏', '霭', '晛'],
    poems: [
      '风暴在云层里写了千年，没有一个字肯落到底部。',
      '它没有可以站立的地面，于是学会在整个天空里漂流。',
      '云带的每一道纹路，都是风未寄出的长信。',
      '如果把耳朵贴上云顶，能听见整颗星缓慢的呼吸。',
    ],
  },
  icegiant: {
    label: '冰巨星', zone: 'outer', size: [16, 26], moons: [1, 4], hab: 0, danger: 6,
    low: '#1a3a6e', high: '#4f8fd0', accent: '#a8dcf0', atmo: '#6fa8e8',
    names: ['凛', '溯', '冥', '澈', '寒', '渊'],
    poems: [
      '寒夜在这里有了具体的形状，缓慢地绕着恒星旋转。',
      '甲烷的雪落进万丈深渊，连回音都结了冰。',
      '它把所有温暖存进地核，像一枚不肯兑现的硬币。',
      '风在这里学会了低音，一唱就是亿万年。',
    ],
  },
  ice: {
    label: '冰封星', zone: 'outer', size: [8, 14], moons: [0, 2], hab: 4, danger: 5,
    low: '#4a5e78', high: '#c8d8e8', accent: '#f0f8ff', atmo: '#a8c8e8',
    names: ['霜', '雪', '凇', '霁', '皓', '皑'],
    poems: [
      '冰壳之下，一整个海洋在黑暗里练习呼吸。',
      '极光替它守夜，把寂静调成缓慢的绿。',
      '雪原收留了所有迷路的光，一并冻成星图。',
      '它把一年的故事，写成了两页：昼，与夜。',
    ],
  },
};

function planetType(rng, zone, feel, usedTypes) {
  /* 每种类型的基础权重，随后被词感、轨道区、系统内多样性修正 */
  const W = {
    lava: 1, rocky: 1.4, desert: 1, ocean: 0.8, life: 0.45, gas: 1, icegiant: 0.8, ice: 1,
  };
  const zoneMul = {
    inner: { lava: 3.2, rocky: 1.8, desert: 1.6, ocean: 0.25, life: 0.02, gas: 0.5, icegiant: 0.05, ice: 0.05 },
    hab:   { lava: 0.35, rocky: 1.4, desert: 1.1, ocean: 1.8, life: 1.5, gas: 0.9, icegiant: 0.25, ice: 0.3 },
    outer: { lava: 0.02, rocky: 0.5, desert: 0.35, ocean: 0.08, life: 0.02, gas: 1.6, icegiant: 2.2, ice: 1.9 },
  };
  const feelMul = {
    lava: { fire: 2.2, water: 0.7, ice: 0.5 },
    rocky: { rocky: 2.0 },
    desert: { desert: 1.9, water: 0.6 },
    ocean: { water: 2.6, fire: 0.7 },
    life: { life: 2.8, love: 1.8, water: 1.5 },
    gas: { gas: 2.2 },
    icegiant: { ice: 1.6 },
    ice: { ice: 2.6, dark: 1.3, fire: 0.4 },
  };
  const used = {};
  for (const t of usedTypes || []) used[t] = (used[t] || 0) + 1;
  let total = 0;
  const keys = Object.keys(W);
  const ws = keys.map(k => {
    let w = W[k] * zoneMul[zone][k];
    const fm = feelMul[k] || {};
    for (const f in fm) w *= 1 + fm[f] * feel[f] * 0.55;
    /* 同一星系里已有的类型被稀释，避免一串相同的行星 */
    if (used[k]) w *= Math.pow(0.38, used[k]);
    total += w; return w;
  });
  let r = rng.range(0, total);
  for (let i = 0; i < keys.length; i++) {
    r -= ws[i];
    if (r <= 0) return keys[i];
  }
  return 'rocky';
}

/* ---------- 行星名：单字根 + 雅号 ---------- */
const NAME_TAILS = ['寰', '屿', '渊', '川', '泽', '汀', '穹', '墟', '歌', '眠', '弦', '桥', '灯', '井', '钟', '门', '舟', '阶', '圃', '原', '屿', '洲', '崖', '谷', '湾'];
const CN_NUM = ['贰', '叁', '肆', '伍', '陆', '柒', '捌'];
function planetName(rng, type, feel, index, usedNames) {
  const def = PLANET_TYPES[type];
  let name = '';
  for (let tries = 0; tries < 8; tries++) {
    const root = rng.pick(def.names);
    name = rng.chance(0.18) ? root : `${root}${rng.pick(NAME_TAILS)}`;
    if (!usedNames.has(name)) break;
  }
  if (usedNames.has(name)) name += '·' + (CN_NUM[usedNames.size % CN_NUM.length]);
  usedNames.add(name);
  return { root: name[0], full: name };
}

/* ---------- 行星特征 ---------- */
const COLORS = ['黛青', '绯红', '鎏金', '月白', '幽蓝', '绯紫', '琥珀', '银灰', '墨绿', '绛紫', '蟹壳青', '藕荷'];
const MATTER = ['玄武岩', '黑曜石', '磷光晶簇', '盐晶', '铁锈色的砂砾', '白玉髓', '黑沙', '浮石', '玻璃质的尘埃', '半透明的冰晶'];
const LIFEFORM = ['孢子云', '硅基珊瑚', '发光的水母群', '游丝般的菌毯', '六足的影兽', '透明的鱼群', '会唱歌的苔原', '随风的絮体'];
const PHENOM = ['风的低语', '陨石雨的余音', '极光的震颤', '雷暴的和弦', '尘卷的独白'];

function planetTraits(rng, p) {
  const pool = [
    `大气中漂浮着会发光的${rng.pick(LIFEFORM)}`,
    `地表覆着${rng.pick(COLORS)}色的${rng.pick(MATTER)}`,
    `峡谷里回荡着${rng.pick(PHENOM)}`,
    `夜面亮着${rng.pick(COLORS)}色的辉光，成因至今成谜`,
    `${rng.pick(MATTER)}山脉沿赤道绵延，峰顶终年不化`,
    `一场持续${rng.int(12, 400)}年的风暴正扫过它的南半球`,
    `地下${rng.int(3, 90)}千米处有液态海洋，探测器曾听见回声`,
    `磁场会唱歌，频率恰好是${rng.int(4, 97)}赫兹`,
    `极冠由${rng.pick(MATTER)}凝结而成，随季节涨落`,
    `自转一周需要${rng.int(9, 800)}个标准时，昼夜像被拉长的叹息`,
    `轨道上残留着一圈规则排列的碎片，像某个文明留下的标点`,
  ];
  const n = p.type === 'life' ? 3 : 2;
  return rng.shuffle(pool).slice(0, n);
}

function civilization(rng, p) {
  if (p.type !== 'life') return null;
  const lvl = rng.int(0, 6);
  const L = ['微生物时代', '海洋纪', '陆行纪', '城邦纪', '轨道纪', '星际纪', '静默纪（已离开）'];
  return { level: lvl, label: L[lvl] };
}

/* ---------- 创世神话 ---------- */
function mythText(rng, ctx) {
  const { sentence, star, era, planets } = ctx;
  const inner = planets[0] || null;
  const outer = planets[planets.length - 1] || null;
  const hab = planets.find(p => p.type === 'life' || p.type === 'ocean');

  const openers = [
    `太初，虚空里只有一句话在回响——「${sentence}」。话音落下时，尘埃忽然有了去处。`,
    `起初什么都没有，直到有人说：「${sentence}」。语言落进黑暗，像火种落进干草。`,
    `这是第${rng.int(2, 8846)}次创世。造物主只肯说一句话：「${sentence}」。`,
  ];
  const p1 = rng.pick(openers);

  const p2 = `${star.full}在第一次闪烁中睁开眼睛。它把光分给${planets.length}颗行星，自己只留下「${star.epithet}」的名声，和一个约定：谁也不许比它先熄灭。`;

  let p3 = '';
  if (inner && outer) {
    p3 = `最内侧的${inner.name}不敢远离炉心，一年只有${rng.int(2, 90)}个昼夜；最外侧的${outer.name}把一年过成了${rng.int(80, 900)}个尘世轮回，慢得像是故意留给回忆。`;
    if (hab && hab !== inner && hab !== outer) {
      p3 += `而在中间，${hab.name}收拢了恰到好处的光——水在那里学会了弯曲，光在那里学会了折返。`;
    }
  }

  const closers = [
    '预言说：当两颗行星的影子第七次重叠，海会记得每一句话。',
    '预言说：所有沉默终将发音，所有的发音终将成星。',
    '预言说：新的句子会落进这片星海，尘埃正在等待下一个动词。',
    '预言说：当这里的文明学会仰望，他们会发现造物主只留下了一个句号——而句号之后，全是留白。',
  ];
  const p4 = rng.pick(closers);

  return [p1, p2, p3, p4].filter(Boolean);
}

/* ---------- 纪元名 ---------- */
const ERA_WORDS = ['低语', '拾光', '衔烛', '坠露', '停云', '拂晓', '回声', '长夜', '初霁', '衍光', '曝野', '抱朴'];
function eraName(rng, sentence) {
  const clean = sentence.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (rng.chance(0.35) && clean.length >= 2) {
    const i = rng.int(0, Math.max(0, clean.length - 2));
    return clean.slice(i, i + 2) + '纪';
  }
  return rng.pick(ERA_WORDS) + '纪';
}

/* ============================================================
 * 创世引擎：句子 → 完整宇宙（纯生成，不触碰任何运行时状态）
 * 依赖：rng.js / 本文件 / planets.js 的 makeNebula / makeStarfield
 * ============================================================ */
const FEEL_LABEL = { fire: '火', water: '水', ice: '冰', life: '草木', desert: '风沙', gas: '云', rocky: '山岩', dark: '夜', bright: '光', love: '爱', time: '时间' };

function createUniverse(sentence) {
  const rng = new RNG('言出法随|' + sentence);
  const feel = readWordFeel(sentence);

  /* 恒星 */
  const cls = pickStarClass(rng.fork('starclass'), feel);
  const sname = starName(rng.fork('starname'), cls, feel);
  const star = {
    cls: cls.cls, label: cls.label, color: cls.color, corona: cls.corona,
    temp: cls.temp, name: sname.name, epithet: sname.epithet, full: sname.full,
    R: rng.range(26, 40),
  };

  const era = eraName(rng.fork('era'), sentence);

  /* 行星轨道与类型 */
  const count = clamp(2 + rng.int(0, 4) + (sentence.trim().length > 8 ? 1 : 0), 2, 7);
  const T0 = rng.range(16, 26);            // 最内行星公转周期（秒@1x）
  const a0 = 150;
  const planets = [];
  const usedNames = new Set();
  for (let i = 0; i < count; i++) {
    const a = a0 * Math.pow(1.38, i) * rng.range(0.92, 1.08);
    const zone = a < 200 ? 'inner' : a < 390 ? 'hab' : 'outer';
    const type = planetType(rng.fork('type' + i), zone, feel, planets.map(p => p.type));
    const def = PLANET_TYPES[type];
    const p = {
      type, def, zone,
      R: rng.range(def.size[0], def.size[1]),
      a, angle0: rng.range(0, Math.PI * 2),
      angVel: (Math.PI * 2 / (T0 * Math.pow(a / a0, 1.5))) * (rng.chance(0.06) ? -1 : 1),
      rotSpeed: rng.range(0.008, 0.03) * (rng.chance(0.5) ? 1 : -1),
      x: 0, y: 0, angle: 0, rot: 0,
      years: Math.pow(a / a0, 1.5),
      hab: clamp(def.hab + rng.int(-1, 1), 0, 10),
      danger: clamp(def.danger + rng.int(-1, 1), 0, 10),
      atmoAlpha: rng.range(0.2, 0.9),
      ringBands: null,
    };
    /* 纹理：记录随机流，逐帧「凝结」，避免铸造时长时间卡顿 */
    const texRng = rng.fork('tex' + i);
    if (type === 'gas') {
      p._stormX = rng.range(0.25, 0.75);
      p._stormY = rng.range(0.3, 0.7);
    }
    p._texRng = texRng;
    p._needCloud = (type === 'ocean' || type === 'life') ? rng.chance(0.85) : false;
    p._cloudRng = p._needCloud ? rng.fork('cloud' + i) : null;
    p.texture = null;
    p.cloudTex = null;
    /* 行星环：只给气态 / 冰类行星，岩质偶有碎屑环 */
    const ringChance = type === 'gas' ? 0.7 : type === 'icegiant' ? 0.55
      : type === 'ice' ? 0.25 : (type === 'rocky' || type === 'desert') ? 0.08 : 0.02;
    if (rng.chance(ringChance)) {
      p.ringTilt = rng.range(-0.38, 0.38);
      p.ringSquash = rng.range(0.16, 0.34);
      p.ringOuter = 2.45;
      p.ringColor = rng.chance(0.5) ? '#c8b49c' : '#a8b4c8';
      p.ringBands = [];
      let r = rng.range(1.5, 1.7);
      while (r < 2.4) {
        const w = rng.range(0.03, 0.10);
        p.ringBands.push({ r, w, alpha: rng.range(0.10, 0.38) * (rng.chance(0.8) ? 1 : 0.4) });
        r += w + rng.range(0.02, 0.09);
      }
    }
    /* 卫星 */
    p.moons = [];
    const nm = rng.int(def.moons[0], def.moons[1]);
    for (let m = 0; m < nm; m++) {
      p.moons.push({
        R: p.R * rng.range(0.20, 0.38),
        dist: p.R * rng.range(2.4, 4.6) + m * p.R * 1.4,
        angVel: p.angVel * rng.range(2.2, 4.5) + 0.1,
        angle: rng.range(0, Math.PI * 2),
      });
    }
    /* 图鉴文案 */
    const nameRng = rng.fork('pname' + i);
    p.name = planetName(nameRng, type, feel, i, usedNames).full;
    p.poem = p.def.poems[rng.fork('poem' + i).int(0, p.def.poems.length - 1)];
    p.traits = planetTraits(rng.fork('traits' + i), p);
    p.civ = civilization(rng.fork('civ' + i), p);
    planets.push(p);
  }

  /* 彗星：偏心椭圆轨道，近日点拖出双尾 */
  let comet = null;
  if (rng.chance(0.65)) {
    comet = {
      a: rng.range(520, 920),
      e: rng.range(0.62, 0.82),
      angle0: rng.range(0, Math.PI * 2),
      angVel: (Math.PI * 2) / (T0 * 2.2),
      angle: 0,
      x: 0, y: 0, r: 0,
    };
  }

  /* 星云 / 星野 / 神话 */
  const hueMap = { fire: 18, water: 205, ice: 215, life: 135, love: 330, dark: 258, bright: 45, desert: 32, gas: 42, rocky: 232 };
  let hue = null, best = 0;
  for (const k in hueMap) if (feel[k] > best) { best = feel[k]; hue = hueMap[k]; }
  if (hue == null) hue = rng.range(0, 360);

  const feelWords = Object.keys(feel)
    .filter(k => !k.startsWith('_') && feel[k] > 0)
    .sort((a, b) => feel[b] - feel[a])
    .slice(0, 3)
    .map(k => FEEL_LABEL[k] || k);

  const universe = {
    sentence, seedHex: rng.seedHex, feel, feelWords,
    star, era, planets, hue, comet,
    nebula: makeNebula(rng.fork('nebula'), hue),
    starfield: makeStarfield(rng.fork('starfield'), 300),
    myth: mythText(rng.fork('myth'), { sentence, star, era, planets }),
    created: new Date(),
  };
  return universe;
}
