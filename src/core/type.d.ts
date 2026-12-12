/**
 * 块类型
 */
interface BlockType {
  id: number;
  x: number;
  y: number;
  // 展示层级（模板中用于 zIndex），始终与全局叠放次序 stackOrder 同向
  level: number;
  type: string;
  // 全局叠放次序：值越大越靠上；点击 / 撤回 / 移出 / 重开后都据此统一重建遮挡关系
  stackOrder: number;
  // 来源区域：level - 层级棋盘块；random - 随机区块块（被“移出”后转为 level）
  origin?: "level" | "random";
  // 随机块来源的随机区下标（仅 origin === "random" 时有意义）
  randomIdx?: number;
  // 0 - 正常（在棋盘 / 随机区）, 1 - 已点击（在槽位）, 2 - 已消除
  status: 0 | 1 | 2;
  // 压住的其他块（几何重叠且叠放次序更低；每次重建后与真实遮挡严格一致）
  higherThanBlocks: BlockType[];
  // 压住本块的其他块（几何重叠且叠放次序更高；为空表示当前可点击）
  lowerThanBlocks: BlockType[];
}

/**
 * 每个格子单元类型
 */
interface ChessBoardUnitType {
  // 放到当前格子里的块（层级越高下标越大）
  blocks: BlockType[];
}

/**
 * 游戏配置类型
 */
interface GameConfigType {
  // 槽容量
  slotNum: number;
  // 需要多少个一样块的才能合成
  composeNum: number;
  // 动物类别数
  typeNum: number;
  // 每层块数（大致）
  levelBlockNum: number;
  // 边界收缩步长
  borderStep: number;
  // 总层数（最小为 2）
  levelNum: number;
  // 随机区块数（数组长度代表随机区数量，值表示每个随机区生产多少块）
  randomBlocks: number[];
  // 动物数组
  animals: string[];
  // 最上层块数（已废弃）
  // topBlockNum: 40,
  // 最下层块数最小值（已废弃）
  // minBottomBlockNum: 20,
}

/**
 * 技能类型
 */
interface SkillType {
  name: string;
  desc: string;
  icon: string;
  action: function;
}
