/* ---------- decision-layer parameters: everything between the model's scores and the blocks ---------- */
const PRM_DEF = [
  ['tsp', '講話門檻', 0.35, 0.1, 0.8, 0.05],
  ['spRatio', '講話須高於唱歌的倍數', 1.3, 1, 2.5, 0.1],
  ['spMuMax', '講話時音樂分數上限', 0.6, 0.2, 1, 0.05],
  ['spMuRatio', '或講話 ≥ 音樂 ×', 0.8, 0.4, 1.5, 0.05],
  ['crT', '觀眾門檻', 0.35, 0.1, 0.8, 0.05],
  ['crMuMax', '觀眾時音樂分數上限', 0.45, 0.1, 1, 0.05],
  ['songMu', '歌曲：音樂分數下限', 0.2, 0.05, 0.6, 0.05],
  ['songSi', '歌曲：唱歌分數下限', 0.15, 0.05, 0.6, 0.05],
  ['quietDb', '安靜（視為空檔）：比平常小幾 dB', 25, 10, 50, 1],
  ['smooth', '平滑半徑（秒）', 2, 0, 6, 1],
  ['gapMerge', '短於幾秒的空檔併入歌曲', 4, 0, 15, 1],
  ['minSong', '短於幾秒的歌改判', 30, 0, 90, 5],
  ['talkMin', '講話段最短（秒）：較短的空檔不算講話段', 20, 4, 40, 2],
  ['talkFrac', '講話佔空檔的比例', 0.3, 0.1, 0.8, 0.05],
  ['novTh', '接歌門檻', 0.55, 0.3, 0.9, 0.05],
  ['novW', '接歌峰值權重', 3, 1, 8, 0.5],
  ['songMean', '歌長平均（秒）', 270, 150, 420, 10],
  ['songSd', '歌長標準差（秒）', 200, 60, 400, 10],
  ['minSplit', '接歌切出的歌最短（秒）', 180, 60, 300, 10],
  ['songMinLen', '歌曲最短（秒）：較短就跨過短空檔併入相鄰歌曲', 180, 0, 300, 10],
  ['mergeGapMax', '可被併入的空檔最長（秒）', 12, 0, 40, 2],
  ['talkRunMin', '歌曲中短於幾秒的「講話」視為歌曲', 20, 0, 40, 2],
  ['dipDb', '很小聲：比平常小幾 dB（換歌的強烈線索）', 20, 8, 40, 2],
  ['dipW', '很小聲對換歌的加分', 0.8, 0, 1.5, 0.1],

  ['useB', '換歌點整場一次決定（1＝用，0＝只用規則）', 1, 0, 1, 1],
  ['bDip', '換歌候選：比前後 40 秒小聲幾 dB', 6, 3, 15, 1],
  ['bHard', '一定換場：比前後小聲幾 dB 且持續 3 秒（0＝不用）', 25, 0, 40, 1],
  ['bLo', '歌長下限（秒，短於此扣分）', 180, 60, 300, 10],
  ['bHi', '歌長上限（秒，長於此扣分）', 360, 240, 600, 20],
  ['bK', '歌長不合理的扣分強度', 2, 0.5, 6, 0.5],
  ['bBias', '每多切一首的加減分', -1, -3, 1, 0.25],
  ['bA', '規則找到的接歌點也當候選（加分）', 0.5, 0, 2, 0.25]
];
const PRM0 = Object.fromEntries(PRM_DEF.map(d => [d[0], d[2]]));
/* the 12 that changed the result on the shows with an answer key (each pushed to its limits); auto-tuning only searches these, the rest stay at their defaults */
const PRM_BASIC = [
  'useB',
  'bDip',
  'bLo',
  'bHi',
  'bK',
  'bBias',
  'bA',
  'tsp',
  'songMu',
  'quietDb',
  'talkRunMin',
  'smooth'
];
const PRM_HELP = {
  bHard: '很深又持續幾秒的安靜（例如開場 SE 和第一首之間）一定切，不受歌長限制；0＝不用',
  useB: '換歌點在「很小聲的地方」裡，依歌長整場一次挑；0＝只用規則',
  bDip: '一秒的音量要比前後 40 秒的中位數低這麼多，才算換歌候選',
  bLo: '歌長在下限～上限之間不扣分；短於下限開始扣',
  bHi: '長於上限開始扣分，越長扣越多',
  bK: '歌長不合理時扣分的強度',
  bBias: '每切一刀的固定加減分；越負越不願意切',
  bA: '規則（模型分數）找到的接歌點也當候選，並加這麼多分',
  tsp: '講話分數高於這個值才可能算講話',
  songMu: '音樂分數高於這個值才算歌',
  quietDb: '比整場常見音量小這麼多 dB 就算安靜',
  talkRunMin: '歌裡短於這個秒數的「講話」視為歌（例如歌中唸白）；講話段也至少要這麼長',
  smooth: '逐秒判斷前後各看幾秒取多數，消掉零星誤判'
};
let PRM = (() => {
  try {
    return { ...PRM0, ...JSON.parse(localStorage.getItem('seg:prm2') || '{}') };
  } catch (_) {
    return { ...PRM0 };
  }
})();
function savePrm() {
  try {
    localStorage.setItem(
      'seg:prm2',
      JSON.stringify(Object.fromEntries(Object.entries(PRM).filter(([k, v]) => v !== PRM0[k])))
    );
  } catch (_) {}
}
function labOf(sp, si, mu, cr, db, qth, ref) {
  const P = PRM,
    talk = sp > P.tsp && sp > si * P.spRatio;
  if (db < qth) return talk ? 1 : 3;
  return talk && (mu < P.spMuMax || sp > mu * P.spMuRatio)
    ? 1
    : cr > P.crT && (mu < P.crMuMax || cr > mu)
      ? 2
      : mu > P.songMu || si > P.songSi
        ? 0
        : sp > 0.15
          ? 1
          : 2;
}
