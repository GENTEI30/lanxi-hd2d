/**
 * 剧情与数值数据：角色 / 技能 / 元素 / 道具 / 敌人 / 对话 / 目标。
 * 与渲染、DOM 解耦，供战斗逻辑、界面、测试共用。
 */

export const ELEMENTS = {
  sword: { name: '剑', glyph: '剑', color: '#f3c368' },
  fire: { name: '火', glyph: '火', color: '#ff7d4d' },
  ice: { name: '冰', glyph: '冰', color: '#8fd9ff' },
  wind: { name: '风', glyph: '风', color: '#a5e8b4' },
  water: { name: '水', glyph: '水', color: '#6fb9ff' },
  nature: { name: '草', glyph: '草', color: '#b0dc6e' },
  none: { name: '无', glyph: '无', color: '#cfc8b8' },
};

export const MAX_BP = 5;
export const MAX_BOOST = 3;
export const MAX_LV = 12;

export function expToNext(lv) { return 30 + (lv - 1) * 26; }

// ---------------------------------------------------------------------------
// 角色
// ---------------------------------------------------------------------------
export const CHARACTERS = {
  luo: {
    id: 'luo', name: '洛伊', role: '旅人', title: '返乡的旅人',
    sheet: 'hero_idle', runSheet: 'hero_run',
    weapon: '旧铁剑', basic: { name: '剑击', type: 'sword', stat: 'atk', power: 1.0 },
    base: { hp: 120, sp: 28, atk: 22, def: 14, elem: 18, spd: 12 },
    growth: { hp: 14, sp: 4, atk: 3.2, def: 2.0, elem: 2.6, spd: 1.2 },
    skills: [
      { id: 'luo_whirl', name: '旋风斩', sp: 6, type: 'sword', stat: 'atk', power: 1.55, target: 'one', desc: '对单体造成剑属性大伤害。' },
      { id: 'luo_sunder', name: '破甲击', sp: 8, type: 'sword', stat: 'atk', power: 1.15, target: 'one', effect: { defDown: { turns: 2, mult: 0.72 } }, desc: '剑属性伤害，并令目标防御下降 2 回合。' },
      { id: 'luo_flame', name: '燎原火', sp: 12, type: 'fire', stat: 'elem', power: 1.02, target: 'allEnemies', desc: '对全体敌人造成火属性伤害。' },
      { id: 'luo_guard', name: '守心式', sp: 5, type: 'sword', stat: 'atk', power: 0.9, target: 'one', effect: { selfDefUp: { turns: 2, mult: 1.3 } }, desc: '剑属性伤害，并令自身防御上升 2 回合。' },
    ],
    bio: '在奥鲁斯特拉东境游历多年的年轻旅人。听说故乡岚溪村的圣火渐弱，赶在黄昏前归来。',
  },
  heng: {
    id: 'heng', name: '阿蘅', role: '药师', title: '采药姑娘',
    sheet: 'hero_idle', runSheet: 'hero_run',
    weapon: '药杵', basic: { name: '药杵敲', type: 'nature', stat: 'atk', power: 0.85 },
    base: { hp: 92, sp: 38, atk: 14, def: 11, elem: 25, spd: 14 },
    growth: { hp: 11, sp: 5, atk: 1.8, def: 1.5, elem: 3.4, spd: 1.4 },
    skills: [
      { id: 'heng_heal', name: '回春药', sp: 7, kind: 'heal', power: 1.65, target: 'ally', desc: '回复一名同伴的体力。' },
      { id: 'heng_mist', name: '药雾', sp: 14, kind: 'heal', power: 0.95, target: 'allAllies', desc: '回复全体同伴的体力。' },
      { id: 'heng_vine', name: '藤鞭', sp: 6, type: 'nature', stat: 'elem', power: 1.55, target: 'one', desc: '对单体造成草属性伤害。' },
      { id: 'heng_tonic', name: '提神散', sp: 4, kind: 'sp', power: 16, target: 'ally', desc: '回复一名同伴的技力。' },
    ],
    bio: '岚溪村的采药姑娘。识得雾中百草，药篓永远比别人的大一码。',
  },
  zhi: {
    id: 'zhi', name: '阿芷', role: '渡手', title: '河湾渡口的船娘',
    sheet: 'hero_idle', runSheet: 'hero_run',
    weapon: '竹篙', basic: { name: '竹篙点', type: 'water', stat: 'atk', power: 0.9 },
    base: { hp: 104, sp: 34, atk: 18, def: 12, elem: 22, spd: 16 },
    growth: { hp: 12, sp: 4.5, atk: 2.4, def: 1.7, elem: 3.0, spd: 1.6 },
    skills: [
      { id: 'zhi_wave', name: '逐浪', sp: 6, type: 'water', stat: 'elem', power: 1.6, target: 'one', desc: '对单体造成水属性伤害。' },
      { id: 'zhi_tide', name: '潮涌', sp: 13, type: 'water', stat: 'elem', power: 1.0, target: 'allEnemies', desc: '对全体敌人造成水属性伤害。' },
      { id: 'zhi_gust', name: '渡风', sp: 9, type: 'wind', stat: 'elem', power: 0.72, target: 'one', hits: 2, desc: '对单体造成 2 段风属性伤害。' },
      { id: 'zhi_step', name: '雾隐步', sp: 5, kind: 'buff', target: 'ally', effect: { spdUp: { turns: 3, mult: 1.4 }, atkUp: { turns: 2, mult: 1.2 } }, desc: '令一名同伴的速度与攻击上升。' },
    ],
    bio: '雾隐渡口的船娘，在河湾撑了三年船。认得每一道暗流，也听得懂雾里的动静。',
  },
};

export function statsFor(charId, lv) {
  const c = CHARACTERS[charId];
  const g = Math.max(0, lv - 1);
  return {
    maxHp: Math.round(c.base.hp + c.growth.hp * g),
    maxSp: Math.round(c.base.sp + c.growth.sp * g),
    atk: Math.round(c.base.atk + c.growth.atk * g),
    def: Math.round(c.base.def + c.growth.def * g),
    elem: Math.round(c.base.elem + c.growth.elem * g),
    spd: Math.round(c.base.spd + c.growth.spd * g),
  };
}

// ---------------------------------------------------------------------------
// 道具
// ---------------------------------------------------------------------------
export const ITEMS = {
  herb_tea: { name: '回春药草', kind: 'heal', amount: 55, inBattle: true, inField: true, desc: '嚼碎后敷于伤处，回复 55 点体力。' },
  spirit_grass: { name: '提神草', kind: 'sp', amount: 24, inBattle: true, inField: true, desc: '辛香扑鼻，回复 24 点技力。' },
  mist_charm: { name: '雾隐护符', kind: 'key', desc: '石牌坊下拾得的旧护符，背面刻着「归墟」二字。' },
};

export const KEY_ITEMS = {
  lantern: { name: '旅人灯笼', desc: '灯芯沾过守火祠的圣火。提在手里，雾中的路会自己亮起来。' },
  mist_charm: { name: '雾隐护符', desc: '石牌坊下拾得的旧护符，背面刻着「归墟」二字。' },
};

// ---------------------------------------------------------------------------
// 敌人
// ---------------------------------------------------------------------------
export const ENEMIES = {
  wisp: {
    id: 'wisp', name: '雾灵', sheet: 'enemy_wisp', frame: 64, worldPx: 64,
    hp: 40, shield: 2, weak: ['sword', 'fire', 'wind'], atk: 12, def: 6, spd: 9, exp: 12, gold: 16,
    skills: [{ name: '雾触', type: 'none', stat: 'atk', power: 1.0, target: 'one' }],
    lore: '山径低处的雾凝成的小精怪，一碰即散，却又无处不在地聚回来。',
  },
  wolf: {
    id: 'wolf', name: '雾狼', sheet: 'enemy_wolf', frame: 64, worldPx: 64,
    hp: 64, shield: 3, weak: ['sword', 'ice', 'fire'], atk: 17, def: 9, spd: 13, exp: 21, gold: 26,
    skills: [
      { name: '撕咬', type: 'none', stat: 'atk', power: 1.25, target: 'one' },
      { name: '嚎叫', type: 'none', kind: 'buff', target: 'self', effect: { atkUp: { turns: 2, mult: 1.25 } } },
    ],
    lore: '被雾浸透了毛皮的山狼，眼里映着两点幽蓝。',
  },
  boss: {
    id: 'boss', name: '雾魇', sheet: 'enemy_boss', frame: 96, worldPx: 96, boss: true,
    hp: 620, shield: 6, weak: ['sword', 'fire', 'wind'], atk: 22, def: 10, spd: 11, exp: 70, gold: 200,
    skills: [
      { name: '雾爪', type: 'none', stat: 'atk', power: 1.28, target: 'one' },
      { name: '蚀雾', type: 'none', stat: 'atk', power: 0.85, target: 'allAllies' },
      { name: '攫魂', type: 'none', stat: 'atk', power: 2.0, target: 'one' },
    ],
    phases: [
      { at: 0.58, name: '真姿', weak: ['ice', 'water', 'nature'], shield: 5, atk: 31, def: 13, spd: 14, skills: ['雾爪', '蚀雾', '深渊雾潮', '攫魂'] },
    ],
    extraSkills: {
      '深渊雾潮': { name: '深渊雾潮', type: 'none', stat: 'atk', power: 1.05, target: 'allAllies' },
    },
    aiPattern: [0, 1, 0, 2, 1, 0, 3, 1],
    lore: '山中积雾得了一点灵性而成形。它把祭坛当成了巢，把圣火当成了食物。',
    intro: [
      { who: '', text: '雾气在祭坛前聚拢、翻涌，凝成一个模糊的人形。两点幽蓝的光，像眼睛一样睁开。' },
      { who: '雾魇', text: '……火……留下……' },
      { who: '洛伊', text: '它把祭坛当成巢了。阿蘅、阿芷，护好身后！' },
      { who: '阿芷', text: '雾要压下来了——' },
    ],
    phaseLine: '雾魇发出一声不似活物的长鸣，形体骤然拔高——这才是它的真姿！',
  },
};

export const ENCOUNTERS = {
  wild: [
    { weight: 34, enemies: ['wisp'] },
    { weight: 22, enemies: ['wisp', 'wisp'] },
    { weight: 28, enemies: ['wolf'] },
    { weight: 16, enemies: ['wisp', 'wolf'] },
  ],
};

// ---------------------------------------------------------------------------
// 目标与提示
// ---------------------------------------------------------------------------
export function objectiveFor(state) {
  const f = state.flags || {};
  const map = state.map;
  if (f.endingSeen || f.bossDefeated) return { title: '尾声', text: '圣火已重燃。岚溪村的灯火，又亮了十二年。' };
  if (!f.talkedElder) return { title: '守火祠的委托', text: '穿过打谷场与望山石阶，前往守火祠与守火人岑伯交谈。' };
  if (!f.enteredWild) return { title: '离开岚溪村', text: '与阿蘅一同穿过村南的石坊，进入雾隐山径。' };
  if (!f.zhiJoined) return { title: '雾隐山径', text: '沿山径向北，渡过石桥调查圣火祭坛。（河湾渡口的船娘阿芷或许愿意同行）' };
  if (!f.bossDefeated) return { title: '圣火祭坛', text: '过石桥后沿石阶登临祭坛，驱散盘踞其上的雾魇。' };
  return { title: '尾声', text: '圣火已重燃。' };
}

// ---------------------------------------------------------------------------
// 对话
// ---------------------------------------------------------------------------
/**
 * 取得一段对话：{ lines: [{ who, text, act? }], onEnd? }
 * who 为空串表示旁白。act 在显示到该句时执行一次。
 */
export function getDialogue(id, game) {
  // 既接受 Game 实例（game.state.flags / game.state.party），也接受裸状态对象（flags / party）
  const st = game && game.state ? game.state : game;
  const f = (st && st.flags) || {};
  const party = (st && st.party) || [];
  const has = (k) => party.includes(k);
  const D = (...lines) => ({ lines });

  switch (id) {
    case 'intro':
      return {
        lines: [
          { who: '', text: '奥鲁斯特拉东境，群山环抱之处，有一道终年不涸的溪涧——岚溪。' },
          { who: '', text: '溪畔的岚溪村，供奉着一簇自先祖时代便燃起的圣火。村人说：火不熄，雾便不入山。' },
          { who: '', text: '可近来，圣火一日弱过一日。山径深处，雾气悄然漫过了石桥……' },
          { who: '', text: '旅人洛伊背着旧行囊，在黄昏前回到了故乡。' },
        ],
      };
    case 'elder':
      if (!f.talkedElder) {
        return {
          lines: [
            { who: '岑伯', text: '洛伊？……当真是你。十年了，你走的时候，还没这祠前的石栏高呢。' },
            { who: '洛伊', text: '岑伯，我在外头听说，村里的圣火出了问题。' },
            { who: '岑伯', text: '不是出了问题，是快熄了。夜里守祠，我常听见祠后的山径里有雾在走路。' },
            { who: '岑伯', text: '按老规矩，圣火衰微，须有守火人往山径尽头的圣火祭坛添薪。可我这把老骨头，连东台的台阶都爬不利索了……' },
            { who: '岑伯', text: '你回来得正是时候。这盏旅人灯笼你拿着——灯芯沾过圣火，雾里的路，它会替你照出来。', act: () => { game.setFlag('talkedElder'); game.addKeyItem('lantern'); game.addItem('herb_tea', 2); game.saveGame(true); game.audio.play('open'); } },
            { who: '岑伯', text: '阿蘅那丫头成日在药圃里打转，她识得雾里的药草。让她随你同去，路上也好有个照应。' },
            { who: '阿蘅', text: '岑伯放心，药篓我背大号的！洛伊哥，我收拾好了，这就走。', act: () => { game.addMember('heng'); game.audio.play('levelup'); } },
            { who: '洛伊', text: '那我们便动身。圣火，一盏也不能让它灭。' },
            { who: '', text: '【阿蘅加入了队伍】【获得 旅人灯笼、回春药草×2】出村口往南，穿过石牌坊便是雾隐山径。' },
          ],
          onEnd: () => { game.toast('新目标：离开岚溪村，前往雾隐山径', 'scroll'); },
        };
      }
      if (f.bossDefeated) {
        return D({ who: '岑伯', text: '听见了吗？祠里的火，又旺起来了。连梁上的灰都震落了一层。' },
          { who: '岑伯', text: '好小子，比你爹当年还像样。歇够了再走——山外的雾，怕是比咱这儿还浓。' });
      }
      return D(
        { who: '岑伯', text: '顺着打谷场往南走就是村口石坊。石阶滑，慢些走。' },
        { who: '岑伯', text: '记住：雾里的东西，先打散它的「气」，再下重手。老秦的铺子就在东台，他嘴碎，但话不糙。' });
    case 'he':
      return D(
        { who: '阿禾', text: '大哥哥，你见过山外头的海吗？' },
        { who: '洛伊', text: '见过。海比山径上的雾还要宽，一眼望不到边。' },
        { who: '阿禾', text: '等我长大了，也要当旅人！……不过得先帮娘把打谷场的谷子收完。' });
    case 'liu':
      if (!f.liuTea) {
        return {
          lines: [
            { who: '柳婶', text: '哎哟，这不是洛伊嘛！快进来坐。歇云居的茶，用的是望山丘接的晨露。' },
            { who: '柳婶', text: '你小时候最爱偷喝我煮的梅子茶……拿着，路上解乏。', act: () => { game.addItem('herb_tea', 1); game.setFlag('liuTea'); game.audio.play('open'); } },
            { who: '', text: '【获得 回春药草×1】' },
            { who: '柳婶', text: '山径上雾重，回来时记得来喝碗热茶。' },
          ],
        };
      }
      return D({ who: '柳婶', text: '山径上雾重，回来时记得来喝碗热茶。给你留着灯，也留着位子。' });
    case 'qin':
      if (!f.qinTip) {
        return {
          lines: [
            { who: '老秦', text: '好钢要配好刀。你那把旧剑，刃口我替你正过了，不收钱。' },
            { who: '老秦', text: '雾里的东西不惧寻常刀剑。得先看破它的路数——用对了属性，把它的「护盾」一层层打掉。' },
            { who: '老秦', text: '护盾一破，它就散了架，还白送咱们一回合。这就叫「破防」！破了防，一刀顶三刀。', act: () => { game.setFlag('qinTip'); } },
            { who: '老秦', text: '还有，攒着 BP 一口气打出去，比零敲碎打强。省着用！' },
          ],
        };
      }
      return D({ who: '老秦', text: '记住：破防、攒 BP、一口气打出去。剩下的，交给你的剑。' });
    case 'shen':
      if (!f.shenLore) {
        return {
          lines: [
            { who: '沈夫子', text: '望山亭是全村最高处。老夫幼时，曾见圣火照得半条山径通明。' },
            { who: '沈夫子', text: '雾魇者，非兽非鬼，乃山中积雾得了一点灵性。圣火若熄，它便成灾；圣火若旺，它自散去。' },
            { who: '沈夫子', text: '它畏风、畏火，也畏锋刃。待它现出真形，所畏之物便会换上一换——此事，老夫只在残卷上见过。', act: () => { game.setFlag('shenLore'); } },
            { who: '沈夫子', text: '若真到了那一步，莫要慌。换个路数，再破它一次便是。' },
          ],
        };
      }
      return D({ who: '沈夫子', text: '真形既现，所畏之物必变。换个路数，再破一次。' });
    case 'heng':
      return D({ who: '阿蘅', text: '我先去跟岑伯说一声，药篓马上就好！' });
    case 'zhi':
      if (!f.zhiJoined) {
        return {
          lines: [
            { who: '阿芷', text: '客官要渡河？今日雾大，末班渡船早收了。' },
            { who: '洛伊', text: '我们不走水路，要去北岸的圣火祭坛。' },
            { who: '阿芷', text: '祭坛？那你们更得小心。这几日起雾的时候，我在竹篙上都看见白霜。雾里有东西。' },
            { who: '阿芷', text: '我在这渡口守了三年船，河湾的每一道暗流我都认得。带上我吧，我替你们撑篙。', act: () => { game.setFlag('zhiJoined'); game.addMember('zhi'); game.audio.play('levelup'); } },
            { who: '阿芷', text: '渡口的灯我熄了。走，过桥往北——雾再大，也大不过河湾的风。' },
          ],
          onEnd: () => { game.toast('【阿芷加入了队伍】', 'party'); },
        };
      }
      return D({ who: '阿芷', text: '过桥往北，沿着石阶一直往上就是祭坛。雾重的时候，跟着灯笼走。' });

    // ---- 村中可交互物 ----
    case 'obj_notice_board':
      return { lines: [
        { who: '', text: '「岚溪村告示」——一、圣火祭典将至，各家备柴三捆。二、夜半之后勿入山径。三、见雾中灯影，勿应、勿追。' },
        { who: '', text: '落款处的朱印已经洇开，像是被水汽浸过。' },
      ] };
    case 'obj_well':
      return { lines: [{ who: '', text: '古井里的水清冽见底，映着一方昏黄的天。井沿有被井绳磨出的深痕。' }] };
    case 'obj_brazier':
      return { lines: [{ who: '', text: '炉中香烟袅袅，混着松脂的气息。守火人说，这是村里最老的一只炉。' }] };
    case 'obj_signpost_arrival':
      return { lines: [{ who: '', text: '木牌上刻着三行字：望山丘 · 守火祠（西）/ 歇云居茶肆（东）/ 雾隐山径（南）。' }] };
    case 'obj_pond_view':
      return { lines: [{ who: '', text: '月沼水面上漂着几盏莲花灯，锦鲤在荷叶间缓缓游过，尾巴一甩，碎了一池灯影。' }] };
    case 'obj_shrine_steps':
      if (f.bossDefeated) return { lines: [{ who: '', text: '祠内圣火高涨，映得梁上的彩绘历历分明。暖意扑面而来。' }] };
      return { lines: [{ who: '', text: '守火祠内，圣火在青铜鼎中低低跳动。殿里没有风，火苗却无端地晃了一下。' }] };
    case 'obj_market_stall':
      if (!f.marketGift) {
        return {
          lines: [
            { who: '', text: '摊上摆着新蒸的米糕和腌梅子。阿禾娘塞给你一包还温热的米糕。' },
            { who: '阿禾娘', text: '路上吃！别学你岑伯，忙起来连饭都忘了。', act: () => { game.addItem('herb_tea', 1); game.setFlag('marketGift'); game.audio.play('open'); } },
            { who: '', text: '【获得 回春药草×1】' },
          ],
        };
      }
      return { lines: [{ who: '', text: '蒸笼冒着白汽，米糕的甜香混着竹叶味。' }] };
    case 'obj_signpost_wild':
      return { lines: [{ who: '', text: '界碑似的木牌：岚溪村（南）/ 圣火祭坛（北 · 过石桥）/ 雾隐渡口（东）。' }] };
    case 'obj_pier':
      return { lines: [{ who: '', text: '栈桥尽头的河湾雾色苍茫。渡船系在木桩边，随水轻轻起伏。对岸的树影里，隐约有几点幽蓝的光。' }] };
    case 'obj_ruin_gate':
      return { lines: [
        { who: '', text: '石牌坊上的刻痕被青苔填去大半，只余二字依稀可辨——「归墟」。' },
        { who: '', text: '穿过去，山径便分作两路：往北是圣火祭坛，往东是河湾渡口。' },
      ] };
    case 'obj_altar':
      if (f.bossDefeated) return { lines: [{ who: '', text: '圣火在鼎中稳稳燃烧，火舌金黄，再无一丝雾气敢近。' }] };
      return { lines: [
        { who: '', text: '圣火祭坛。鼎中的火苗只剩下豆大一点，四周的石面上凝着一层湿冷的白霜。' },
        { who: '', text: '祭坛上的供薪早已烧尽，可灰烬里却有新的、不属于木柴的黑色绒毛——像是有什么东西把这里当成了巢。' },
      ] };

    // ---- 结局 ----
    case 'ending':
      return {
        lines: [
          { who: '', text: '祭坛上，最后一缕雾在火光里散尽。' },
          { who: '', text: '圣火陡然拔高，金红的焰心舔过夜空，顺着山径一路燃回了村中的守火祠。' },
          { who: '', text: '那一夜，岚溪村的人都说，十年未见的通明灯火，又照亮了半条山。' },
          { who: '阿蘅', text: '火……真的亮了。洛伊哥，你看见了吗？' },
          { who: '阿芷', text: '河湾那边也亮了。连渡口的雾，都散了一半。' },
          { who: '洛伊', text: '圣火重燃了。可山外的雾，还在更远的地方等着。' },
          { who: '', text: '而旅人洛伊知道，这不过是一段旅程的开始。' },
        ],
        onEnd: () => { game.triggerEnding(); },
      };
    default:
      return { lines: [{ who: '', text: '……' }] };
  }
}

/** 宝箱内容。 */
export const CHESTS = {
  chest_hill: { name: '旧木宝箱', gold: 120, items: { spirit_grass: 1 }, text: '箱里躺着几束晒干的提神草，还有一小袋叶币。' },
  chest_grove: { name: '缠藤的宝箱', gold: 160, items: { herb_tea: 2, spirit_grass: 1 }, charm: true, text: '箱底压着一枚刻有「归墟」二字的旧护符，旁边的药草竟还没受潮。' },
};

export const ENDING_CREDITS = [
  ['歧路旅人：岚溪纪行', '序章 · 圣火重燃'],
  ['世界观', '基于《歧路旅人》(OCTOPATH TRAVELER) 的同人创作'],
  ['美术', '48×48 角色 / 64×64 敌人 / 93 张贴图 · 全部程序化像素生成'],
  ['技术', '零第三方依赖 · 自研 WebGL2 HD-2D 渲染管线与静态服务器'],
  ['', '感谢游玩 · 旅程仍将继续'],
];
