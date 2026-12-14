// 怪物特性 — every ordinary monster has one trait that rewards (or punishes) specific tactics.
// Each stage becomes a small tactical puzzle (target priority, skill timing, formation) rather than a pure stat check.
// Each trait lists its `counter` in plain words, shown in the battle intel panel.
export type TraitId =
  | "pack" | "ironhide" | "mend"
  | "decoy" | "thorns" | "silence"
  | "poison" | "dodge" | "revive"
  | "curse" | "guard" | "split"
  | "devour" | "frenzy" | "gaze";

export interface TraitDef { id: TraitId; name: string; desc: string; counter: string }

export const TRAITS: Record<TraitId, TraitDef> = {
  pack: { id: "pack", name: "抱團", desc: "身邊每多一隻活著的同伴，自己受到的傷害 −12%（最多 −36%）。", counter: "先集火一隻把團拆開，或用範圍技能一次打全部。" },
  ironhide: { id: "ironhide", name: "鐵皮", desc: "普通攻擊只有一半傷害；技能、灼燒、神獸不受影響。", counter: "別靠平 A：技能轉好就放，灼燒與神獸照常有效。" },
  mend: { id: "mend", name: "回春", desc: "每 4 秒治療血量比例最低的同伴（最大生命的 14%）。", counter: "先殺治療者（她在後排）：用「後排優先」戰術，或點她集火。" },
  decoy: { id: "decoy", name: "替身", desc: "每 7 秒挑釁 3 秒：全隊只能打它，它挨打 −50%。其他怪不受影響。", counter: "挑釁期間用範圍技能打其他怪；不要把單體技能浪費在替身上。" },
  thorns: { id: "thorns", name: "荊棘", desc: "被打時反彈 30% 的傷害（灼燒不會被反彈）。", counter: "用灼燒與神獸；單發高傷害技能別對它放；有護盾的前排吃反彈很舒服。" },
  silence: { id: "silence", name: "水咒", desc: "每 6 秒讓一名神明的主動技冷卻 +4 秒。", counter: "優先殺水鬼（後排）；技能被拖慢時，讓冷卻短的神明輸出。" },
  poison: { id: "poison", name: "劇毒", desc: "每次命中都附帶 3 秒中毒。", counter: "帶淨化的輔助，或讓護盾先吃掉毒。" },
  dodge: { id: "dodge", name: "飄忽", desc: "有 35% 閃開單體攻擊；範圍技能與灼燒一定命中。", counter: "用範圍技能與灼燒；把單體輸出留給別的怪。" },
  revive: { id: "revive", name: "屍變", desc: "第一次倒下後 2 秒起身，帶著 40% 生命。被灼燒打死就不會起身。", counter: "用範圍灼燒補最後一擊（只燒後排的刺客燒不到它），或先去打別的怪、等它起身再一起收。" },
  curse: { id: "curse", name: "咒羽", desc: "每 7 秒讓攻擊最高的神明攻擊 −20%，持續 6 秒。", counter: "帶淨化解咒，或先殺墮羽侍。" },
  guard: { id: "guard", name: "守護", desc: "它活著時，其他怪受到的傷害 −30%；它站在後排。", counter: "石魔很耐打，追著它打不划算：用「威脅優先」戰術先清會作怪的妖物，石魔留到最後。" },
  split: { id: "split", name: "分裂", desc: "倒下時分裂成兩團小雲霧（35% 生命）。", counter: "用範圍技能，或把它留到最後一個殺。" },
  devour: { id: "devour", name: "吞噬", desc: "場上每有一隻怪倒下，自己攻擊 +15%（最多疊 5 次）。", counter: "先殺混沌影，別讓它越吃越強。" },
  frenzy: { id: "frenzy", name: "狂怒", desc: "血量低於 40% 時，攻擊 +50%、速度 +30%。", counter: "用眩暈壓制，或一口氣爆發把它打穿；開盾撐過狂怒期。" },
  gaze: { id: "gaze", name: "凝視", desc: "蓄力 2 秒後，眩暈一名神明 2.5 秒；眩暈或沉默可打斷。", counter: "用眩暈或沉默打斷它，或先殺魔瞳（後排）。" },
};

/** which monster has which trait */
export const TRAIT_OF: Record<string, TraitId> = {
  e_xiaogui: "pack", e_shanxiao: "ironhide", e_huyao: "mend",
  e_goushou: "decoy", e_kulou: "thorns", e_shuigui: "silence",
  e_wugong: "poison", e_feitou: "dodge", e_yexing: "revive",
  e_duoyu: "curse", e_shimo: "guard", e_yunwu: "split",
  e_hundun: "devour", e_shihun: "frenzy", e_motong: "gaze",
  // Chapters 6-8 Cross-Mythology Monsters
  e_baigu: "revive", e_zhizhu: "poison", e_honghaier: "frenzy",
  e_medusa: "gaze", e_cerberus: "pack", e_frostgiant: "ironhide",
  e_sphinx: "guard", e_shuten: "thorns", e_xiangliu: "split",
  e_valkyrie_shadow: "dodge",
};

export const traitOf = (defId: string): TraitDef | null => { const t = TRAIT_OF[defId]; return t ? TRAITS[t] : null; };

/** numbers kept together so tests and balance read them in one place */
export const TN = {
  /** 前排掩護: a monster in the back row takes this much less from single-target hits while a front-row monster still lives (原創) */
  coverCut: 0.25,
  packPer: 0.12, packMax: 0.36,
  ironhideBasic: 0.5,
  mendEvery: 4, mendPct: 0.14,
  decoyEvery: 7, decoyDur: 3, decoyTaken: 0.5,
  thornsReflect: 0.3,
  silenceEvery: 6, silenceCd: 4,
  poison: { coef: 0.12, dur: 3 },
  dodgeChance: 0.35,
  reviveDelay: 2, reviveHp: 0.4,
  curseEvery: 7, curseAtk: -0.2, curseDur: 6,
  guardCut: 0.3,
  splitHp: 0.35, splitAtk: 0.5, splitCount: 2,
  devourPer: 0.15, devourMax: 5,
  frenzyBelow: 0.4, frenzyAtk: 0.5, frenzySpd: 0.3,
  gaze: { windup: 2, stun: 2.5, cd: 9 },
};
