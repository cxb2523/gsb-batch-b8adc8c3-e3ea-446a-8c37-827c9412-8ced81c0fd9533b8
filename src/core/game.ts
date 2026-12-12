/**
 * 游戏逻辑 V3（叠层三消 · 状态一致性重构版）
 *
 * 一致性不变量（撤回 / 移出 / 洗牌 / 破坏 / 圣光任意先后顺序、任意快速连点、
 * 任意次重开都成立）：
 *
 * 1. 遮挡关系是“派生状态”，而不是靠增量双向绑定维护的缓存。
 *    每次棋盘结构 / 坐标变化后，都依据【当前仍在层级棋盘上的方块 + 几何重叠
 *    （每个方块占 3x3 网格，锚点坐标差 <= 2 即相交）+ 全局唯一叠放次序
 *    stackOrder】全量重建 higherThanBlocks / lowerThanBlocks，并令
 *    level === stackOrder，使 DOM 的 disabled 样式、点击守卫与真实遮挡三者
 *    永远吻合，不会出现“点不动”或“提前解锁”。
 * 2. 槽位以紧凑前缀数组 slotBlocks 为唯一权威（长度即占用数，无 null 空洞），
 *    slotAreaVal（定长视图）与 currSlotNum 每次由它派生；入槽 / 三消 / 移出 /
 *    撤回都走同一组同步流程，槽位占用与容量永远准确。
 * 3. 操作历史与槽位严格对应：点击入统一撤回栈（层级块与随机块都可撤回）；
 *    消除后失效记录按状态惰性剔除；移出 / 破坏按 id 摘除记录；撤回按 id 从
 *    槽位移除并把块放回点击前的位置（层级块回原坐标与原 stackOrder，
 *    随机块回原随机区队首），随后统一重建关系。
 * 4. doStart 是完整的局内重置：allBlocks / blockData / levelBlocks /
 *    randomAreas / slotBlocks / chessBoard / 历史栈 / 计数 / 技能开关全部
 *    重建或清空，同一 useGame 实例反复重开也不会累积方块、槽位或遮挡关系。
 * 5. 所有状态变更都是同步原子操作；点击入口再以 status / 槽容量 / 来源队首 /
 *    遮挡关系做数据守卫，连续快速点击同一方块只会生效一次，不产生重复入槽或
 *    计数漂移。
 *
 * @author yupi https://github.com/liyupi（原 V2），一致性修复重写
 */
import { useGlobalStore } from "./globalStore";
import { ref, toRaw } from "vue";
import { defaultGameConfig } from "./gameConfig";

/**
 * Fisher–Yates 洗牌（返回新数组，不修改入参）。
 * 直接在调用时读取全局 Math.random，保证随机源可被统一播种 / 替换，
 * 避免某些工具库在模块加载时缓存原生 Math.random 导致重放不一致。
 */
const shuffleArray = <T>(input: T[]): T[] => {
  const arr = input.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/**
 * 一次可撤回的点击记录
 */
interface UndoEntry {
  block: BlockType;
  // level - 层级棋盘块（撤回回原坐标）；random - 随机区块块（撤回回原队首）
  kind: "level" | "random";
  randomIdx: number;
}

/**
 * 经过兜底归一化的本局配置（自定义页面可能传入非法 / 越界值）
 */
interface NormalizedGameConfig {
  slotNum: number;
  composeNum: number;
  typeNum: number;
  levelBlockNum: number;
  borderStep: number;
  levelNum: number;
  randomBlocks: number[];
  animals: string[];
}

const useGame = () => {
  const globalStore = useGlobalStore();

  // 游戏状态：0 - 初始化, 1 - 进行中, 2 - 失败结束（槽满）, 3 - 胜利
  const gameStatus = ref(0);

  // 各层块视图（权威列表 levelBlocks 的副本引用；已点走 / 已消除块保留在列表中，
  // 由 status 控制 v-if 渲染，保证 v-for key 稳定）
  const levelBlocksVal = ref<BlockType[]>([]);
  // 随机区块视图（每个数组是一摞，下标 0 为队首可点击块）
  const randomBlocksVal = ref<BlockType[][]>([]);
  // 插槽区定长视图（slotNum 个槽，空位为 null，供模板按槽位渲染）
  const slotAreaVal = ref<(BlockType | null)[]>([]);

  // 当前槽占用数（始终由 slotBlocks 派生同步）
  const currSlotNum = ref(0);

  // 总块数
  const totalBlockNum = ref(0);

  // 已消除块数（始终等于 allBlocks 中 status === 2 的数量）
  const clearBlockNum = ref(0);

  // 总共划分 24 x 24 的格子，每个块占 3 x 3 的格子，锚点坐标范围 0 ~ 21
  const boxWidthNum = 24;
  const boxHeightNum = 24;

  // 每个格子的宽高（px）
  const widthUnit = 14;
  const heightUnit = 14;

  // ---- 以下均为当前局的权威闭包状态，doStart 时整体重建 / 清空 ----

  // 保存当前局所有块（层级块 + 随机块 + 槽内块 + 已消除块），块守恒的权威清单
  let allBlocks: BlockType[] = [];
  const blockData: Record<number, BlockType> = {};

  // 层级棋盘块权威列表（生成的层级块 + 由槽位移回的块）
  let levelBlocks: BlockType[] = [];
  // 随机区块权威列表
  let randomAreas: BlockType[][] = [];
  // 槽位权威数组：始终是紧凑前缀（无 null 空洞），长度即当前槽占用数
  let slotBlocks: BlockType[] = [];

  // 整个棋盘的网格缓存（锚点格子 -> 登记在该锚点的层级块），
  // 每次 rebuildRelations 从 levelBlocks 派生重建，不做增量维护
  let chessBoard: ChessBoardUnitType[][] = createChessBoard();

  // 统一撤回栈（包含层级块与随机块点击），顺序与点击顺序一致
  const undoStack: UndoEntry[] = [];
  // 对外保留的操作历史（仅层级块、且当前仍在槽内可撤回）；
  // 始终原地同步，保证外部持有的数组引用有效
  const opHistory: BlockType[] = [];

  // 下一个可用的全局叠放次序（移出回棋盘的块使用，保证置于最顶层）
  let nextStackOrder = 1;

  // 本局生效配置（doStart 时从全局 store 读取并归一化）
  let config: NormalizedGameConfig = normalizeConfig(globalStore.gameConfig);

  // region 技能相关

  const isHolyLight = ref(false);
  const canSeeRandom = ref(false);

  // endregion

  /**
   * 创建空棋盘网格
   */
  function createChessBoard(): ChessBoardUnitType[][] {
    const board = new Array<ChessBoardUnitType[]>(boxWidthNum);
    for (let i = 0; i < boxWidthNum; i++) {
      board[i] = new Array<ChessBoardUnitType>(boxHeightNum);
      for (let j = 0; j < boxHeightNum; j++) {
        board[i][j] = { blocks: [] };
      }
    }
    return board;
  }

  /**
   * 把外部传入的配置归一化为安全整数 / 合法数组，
   * 避免自定义配置缺省、越界或动物图案不足导致状态漂移 / 死循环
   */
  function normalizeConfig(
    raw: Partial<GameConfigType> | undefined
  ): NormalizedGameConfig {
    const toInt = (
      value: unknown,
      fallback: number,
      min: number,
      max: number
    ) => {
      const n = Math.floor(Number(value));
      return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
    };
    const animals =
      raw && Array.isArray(raw.animals) && raw.animals.length > 0
        ? raw.animals.map((item) => String(item))
        : [...defaultGameConfig.animals];
    const rawRandom =
      raw && Array.isArray(raw.randomBlocks)
        ? raw.randomBlocks
        : defaultGameConfig.randomBlocks;
    const randomBlocks = rawRandom.slice(0, 10).map((n) => toInt(n, 0, 0, 40));
    return {
      slotNum: toInt(raw?.slotNum, 7, 1, 20),
      composeNum: toInt(raw?.composeNum, 3, 1, 9),
      typeNum: toInt(raw?.typeNum, 12, 1, Math.min(animals.length, 30)),
      levelBlockNum: toInt(raw?.levelBlockNum, 24, 1, 80),
      borderStep: Number.isFinite(Number(raw?.borderStep))
        ? Math.min(20, Math.max(0, Math.floor(Number(raw?.borderStep))))
        : 1,
      levelNum: toInt(raw?.levelNum, 6, 1, 16),
      randomBlocks: randomBlocks.length > 0 ? randomBlocks : [8, 8],
      animals,
    };
  }

  /**
   * 取方块的原始对象（模板事件传入的可能是 Vue 响应式代理，
   * 引擎内部权威状态统一使用原始对象，身份比较以 id / 原始引用为准）
   */
  const rawBlock = (block: BlockType): BlockType => toRaw(block) as BlockType;

  /**
   * 两个方块的 3x3 覆盖区域是否几何重叠
   * （锚点坐标差 <= 2 即存在交集，与生成时扫描的锚点范围一致）
   */
  const isOverlap = (a: BlockType, b: BlockType): boolean =>
    Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;

  /**
   * 重置对外 opHistory 为“当前仍可撤回的层级块”列表（保持同一数组引用）
   */
  const syncOpHistory = () => {
    opHistory.length = 0;
    for (const entry of undoStack) {
      const b = entry.block;
      if (
        entry.kind === "level" &&
        b.status === 1 &&
        slotBlocks.some((slotBlock) => slotBlock.id === b.id)
      ) {
        opHistory.push(b);
      }
    }
  };

  /**
   * 从统一撤回栈与对外 opHistory 中摘除指定方块的记录
   * （移出 / 破坏 / 消除时调用，避免后续撤回错位或重复）
   */
  const removeUndoRecords = (blockId: number) => {
    for (let i = undoStack.length - 1; i >= 0; i--) {
      if (undoStack[i].block.id === blockId) {
        undoStack.splice(i, 1);
      }
    }
    syncOpHistory();
  };

  /**
   * 依据当前层级棋盘上所有正常方块的“坐标 + 全局叠放次序”，
   * 全量重建遮挡关系、展示层级与网格缓存。
   *
   * 这是“可点击状态”的唯一权威来源：
   * - 几何重叠的任意一对方块，stackOrder 小的一方被 stackOrder 大的一方压住；
   * - lowerThanBlocks 非空 => 被挡住（UI 置灰且点击守卫拒绝，圣光 / 强制除外）；
   * - level 取 stackOrder，保证 CSS zIndex 上下关系与遮挡方向严格一致；
   * - 不在层级棋盘上的块（槽内 / 已消除 / 随机区）关系一律清空。
   */
  const rebuildRelations = () => {
    // 1. 清空本局所有方块的旧关系与展示层级
    for (const block of allBlocks) {
      block.higherThanBlocks = [];
      block.lowerThanBlocks = [];
      block.level = 0;
    }

    // 2. 重建网格缓存，并收集当前权威层级列表中仍处于正常状态的方块
    chessBoard = createChessBoard();
    const boardBlocks: BlockType[] = [];
    const seenIds = new Set<number>();
    for (const block of levelBlocks) {
      const raw = rawBlock(block);
      if (raw.status !== 0 || seenIds.has(raw.id)) {
        continue;
      }
      seenIds.add(raw.id);
      boardBlocks.push(raw);
      if (
        raw.x >= 0 &&
        raw.y >= 0 &&
        raw.x < boxWidthNum &&
        raw.y < boxHeightNum
      ) {
        chessBoard[raw.x][raw.y].blocks.push(raw);
      }
    }

    // 3. 两两判定几何重叠，按 stackOrder 单向建立双向关系（同次序以 id 兜底，保证可复现）
    for (let i = 0; i < boardBlocks.length; i++) {
      const a = boardBlocks[i];
      for (let j = i + 1; j < boardBlocks.length; j++) {
        const b = boardBlocks[j];
        if (!isOverlap(a, b)) {
          continue;
        }
        const aLower =
          a.stackOrder < b.stackOrder ||
          (a.stackOrder === b.stackOrder && a.id < b.id);
        const lower = aLower ? a : b;
        const higher = aLower ? b : a;
        lower.lowerThanBlocks.push(higher);
        higher.higherThanBlocks.push(lower);
      }
    }

    // 4. 展示层级与叠放次序严格同向（模板 zIndex = 100 + level）
    for (const block of boardBlocks) {
      block.level = block.stackOrder;
    }
  };

  /**
   * 由权威槽位数组派生定长槽位视图与占用计数
   */
  const syncSlotView = () => {
    const view: (BlockType | null)[] = new Array(config.slotNum).fill(null);
    slotBlocks.forEach((block, index) => {
      if (index < config.slotNum) {
        view[index] = block;
      }
    });
    slotAreaVal.value = view;
    currSlotNum.value = slotBlocks.length;
  };

  /**
   * 同步全部视图引用，确保 Vue 重渲染文案 / class / style
   * （引擎内部直接修改原始对象，每次状态变更后统一刷新视图）
   */
  const syncViews = () => {
    levelBlocksVal.value = levelBlocks.slice();
    randomBlocksVal.value = randomAreas.slice();
    syncSlotView();
  };

  /**
   * 设置棋盘容器像素尺寸（真实页面存在 .level-board；无头 / 纯逻辑环境可能没有）
   */
  const applyBoardSize = () => {
    if (typeof document === "undefined") {
      return;
    }
    const boardDoms = document.getElementsByClassName("level-board");
    const boardDom = boardDoms && (boardDoms[0] as HTMLElement | undefined);
    if (boardDom) {
      boardDom.style.width = widthUnit * boxWidthNum + "px";
      boardDom.style.height = heightUnit * boxHeightNum + "px";
    }
  };

  /**
   * 生成一批层级块的坐标（分批生成、边界逐批收缩、同批次锚点不完全重复）
   * @param blocks 本批方块
   * @param minX  x 偏移下界
   * @param minY  y 偏移下界
   * @param maxX  x 随机跨度上界（沿用原算法表达式）
   * @param maxY  y 随机跨度上界
   */
  const genLevelBlockPos = (
    blocks: BlockType[],
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ) => {
    // 记录这批块已使用的锚点，保证同批次元素不能完全重叠
    const currentPosSet = new Set<string>();
    for (const block of blocks) {
      let newPosX = 0;
      let newPosY = 0;
      let key = "";
      let tries = 0;
      do {
        // 与原算法一致：Math.floor(Math.random() * maxX) + minX
        newPosX = Math.floor(Math.random() * Math.max(1, maxX)) + minX;
        newPosY = Math.floor(Math.random() * Math.max(1, maxY)) + minY;
        // 归一化到合法锚点范围 0 ~ 21（3x3 区域不越出 24x24 棋盘）
        newPosX = Math.min(boxWidthNum - 3, Math.max(0, newPosX));
        newPosY = Math.min(boxHeightNum - 3, Math.max(0, newPosY));
        key = newPosX + "," + newPosY;
        tries++;
      } while (currentPosSet.has(key) && tries < 500);
      block.x = newPosX;
      block.y = newPosY;
      currentPosSet.add(key);
    }
  };

  /**
   * 建局：规划块数、分配并打乱图案、生成全部方块与坐标
   * （只负责构建当前局数据；旧状态的清理由 doStart 完成）
   */
  const buildLevel = (cfg: NormalizedGameConfig) => {
    // 1. 规划块数：总块数必须是 composeNum * typeNum 的倍数，
    //    保证每种图案数量都是合成数的整数倍，避免天然死局
    const blockNumUnit = cfg.composeNum * cfg.typeNum;

    const totalRandomBlockNum = cfg.randomBlocks.reduce(
      (pre: number, curr: number) => pre + curr,
      0
    );

    const minBlockNum = cfg.levelNum * cfg.levelBlockNum + totalRandomBlockNum;

    totalBlockNum.value = minBlockNum;
    if (totalBlockNum.value % blockNumUnit !== 0) {
      totalBlockNum.value =
        (Math.floor(minBlockNum / blockNumUnit) + 1) * blockNumUnit;
    }

    // 2. 分配图案（依次循环取需要的动物，再整体洗牌）
    const animalBlocks: string[] = [];
    const needAnimals = cfg.animals.slice(0, cfg.typeNum);
    const animalAt = (index: number): string => {
      const direct = needAnimals[index % cfg.typeNum];
      if (direct !== undefined) {
        return direct;
      }
      return cfg.animals[index % cfg.animals.length] ?? "?";
    };
    for (let i = 0; i < totalBlockNum.value; i++) {
      animalBlocks.push(animalAt(i));
    }
    const randomAnimalBlocks = shuffleArray(animalBlocks);

    // 3. 创建全部方块；生成顺序即初始叠放次序（id 越大越晚生成、越靠上）
    for (let i = 0; i < totalBlockNum.value; i++) {
      const newBlock: BlockType = {
        id: i,
        x: 0,
        y: 0,
        level: 0,
        stackOrder: i + 1,
        type: randomAnimalBlocks[i],
        origin: "level",
        status: 0,
        higherThanBlocks: [] as BlockType[],
        lowerThanBlocks: [] as BlockType[],
      };
      allBlocks.push(newBlock);
      blockData[i] = newBlock;
    }
    // 之后通过“移出”回到棋盘的块使用更大的次序，保证置于最顶层
    nextStackOrder = totalBlockNum.value + 1;

    let pos = 0;

    // 4. 切出随机区块（每摞的前面为队首）
    const randomAreasNew: BlockType[][] = [];
    cfg.randomBlocks.forEach((randomBlockNum: number, idx: number) => {
      randomAreasNew[idx] = [];
      for (let i = 0; i < randomBlockNum; i++) {
        const block = allBlocks[pos];
        block.origin = "random";
        block.randomIdx = idx;
        randomAreasNew[idx].push(block);
        pos++;
      }
    });

    // 5. 剩余块作为层级块，分 levelNum 批生成坐标，边界逐批收缩
    const levelNew: BlockType[] = [];
    let leftBlockNum = totalBlockNum.value - totalRandomBlockNum;
    let minX = 0;
    let maxX = 22;
    let minY = 0;
    let maxY = 22;
    for (let i = 0; i < cfg.levelNum; i++) {
      let nextBlockNum = Math.min(cfg.levelBlockNum, leftBlockNum);
      // 最后一批分配所有剩余块
      if (i === cfg.levelNum - 1) {
        nextBlockNum = leftBlockNum;
      }
      // 边界收缩（四个方向轮流）
      if (cfg.borderStep > 0 && i > 0) {
        const dir = i % 4;
        if (dir === 0) {
          minX += cfg.borderStep;
        } else if (dir === 1) {
          maxY -= cfg.borderStep;
        } else if (dir === 2) {
          minY += cfg.borderStep;
        } else {
          maxX -= cfg.borderStep;
        }
      }
      const nextGenBlocks = allBlocks.slice(pos, pos + nextBlockNum);
      levelNew.push(...nextGenBlocks);
      pos = pos + nextBlockNum;
      genLevelBlockPos(nextGenBlocks, minX, minY, maxX, maxY);
      leftBlockNum -= nextBlockNum;
      if (leftBlockNum <= 0) {
        break;
      }
    }

    return { levelNew, randomAreasNew };
  };

  /**
   * 开始 / 重开一局：无论此前进行到什么状态（哪怕槽满失败、胜利、大量辅助操作），
   * 都在同一个引擎实例上完全回到干净的新局，不残留任何引用、计数或遮挡关系。
   */
  const doStart = () => {
    // 0. 状态机与技能开关复位
    gameStatus.value = 0;
    isHolyLight.value = false;
    canSeeRandom.value = false;

    // 1. 计数 / 占用复位
    clearBlockNum.value = 0;
    totalBlockNum.value = 0;
    currSlotNum.value = 0;

    // 2. 清空全部权威集合 / 历史 / 棋盘（解除对旧方块对象的所有引用）
    allBlocks = [];
    Object.keys(blockData).forEach((key) => {
      delete blockData[Number(key)];
    });
    levelBlocks = [];
    randomAreas = [];
    slotBlocks = [];
    undoStack.length = 0;
    opHistory.length = 0;
    nextStackOrder = 1;
    chessBoard = createChessBoard();

    // 3. 读取当前难度配置（首页选择 / 自定义页写入 store），归一化后建局
    config = normalizeConfig(globalStore.gameConfig);
    const { levelNew, randomAreasNew } = buildLevel(config);
    levelBlocks = levelNew;
    randomAreas = randomAreasNew;

    // 4. 统一计算初始遮挡关系（可点击状态的唯一权威）
    rebuildRelations();

    // 5. 同步全部视图与棋盘尺寸，进入进行中
    syncViews();
    applyBoardSize();
    gameStatus.value = 1;
  };

  /**
   * 点击块事件（所有点击的唯一入口；模板点击与破坏 / 外部调用都经过这里）
   * @param block 被点击的块（传入 Vue 响应式代理也可）
   * @param randomIdx 随机区域下标，>= 0 表示点击的是随机区队首
   * @param force 强制移除（破坏技能使用，忽略遮挡限制；仍受槽容量与状态守卫）
   */
  const doClickBlock = (block: BlockType, randomIdx = -1, force = false) => {
    if (!block) {
      return;
    }
    const target = rawBlock(block);

    // 胜利后不再接受操作
    if (gameStatus.value === 3) {
      return;
    }
    // 已在槽位 / 已消除 / 已点击的块不能再次入槽（快速连点同一 DOM 由此拦截）
    if (target.status !== 0) {
      return;
    }
    // 槽位已满（失败态）时不能再入槽；撤回 / 移出腾出空间后可继续
    if (slotBlocks.length >= config.slotNum) {
      return;
    }

    const isRandomClick = randomIdx >= 0;
    if (isRandomClick) {
      const area = randomAreas[randomIdx];
      // 必须是该随机区当前队首，防止快速连点到已陈旧的元素
      if (!area || area.length === 0 || area[0].id !== target.id) {
        return;
      }
    } else {
      // 层级块必须属于当前层级棋盘权威列表
      if (!levelBlocks.some((item) => item.id === target.id)) {
        return;
      }
    }

    // 遮挡守卫：存在压住它的块时拒绝（强制破坏 / 圣光除外）
    const isBlocked = target.lowerThanBlocks.length > 0;
    if (isBlocked && !force && !isHolyLight.value) {
      return;
    }

    // 校验全部通过，本次点击生效；圣光一次性消耗（仅在真正生效时）
    if (isHolyLight.value) {
      isHolyLight.value = false;
    }

    // 1. 标记为已点击（进入槽位）并记录撤回历史
    target.status = 1;
    undoStack.push({
      block: target,
      kind: isRandomClick ? "random" : "level",
      randomIdx: isRandomClick ? randomIdx : -1,
    });

    // 2. 从原位置摘除：随机区队首出栈；层级块无需手动改网格，
    //    rebuildRelations 会依据 levelBlocks + status 自动排除它
    if (isRandomClick) {
      randomAreas[randomIdx] = randomAreas[randomIdx].slice(1);
    }

    // 3. 加入权威紧凑槽位
    slotBlocks.push(target);

    // 4. 统计槽内图案数量，执行三消：
    //    任意图案计数达到 composeNum 时，槽内该图案的所有块一并消除
    const typeCount = new Map<string, number>();
    slotBlocks.forEach((slotBlock) => {
      typeCount.set(slotBlock.type, (typeCount.get(slotBlock.type) ?? 0) + 1);
    });

    let clearedNum = 0;
    const survivors: BlockType[] = [];
    slotBlocks.forEach((slotBlock) => {
      if ((typeCount.get(slotBlock.type) ?? 0) >= config.composeNum) {
        slotBlock.status = 2;
        clearedNum++;
      } else {
        survivors.push(slotBlock);
      }
    });

    if (clearedNum > 0) {
      clearBlockNum.value += clearedNum;
      slotBlocks = survivors;
      // 失效的点击记录（对应块已消除）由撤回流程惰性剔除；
      // 这里立即同步对外 opHistory，保证其只含当前可撤回的层级块
      syncOpHistory();
    }

    // 5. 全量重建遮挡关系（被点走的顶层块消失后，下层块立即按真实关系解锁）
    rebuildRelations();

    // 6. 同步视图与计数
    syncViews();
    syncOpHistory();

    // 7. 结算状态：胜利优先；否则槽满判负（可由撤回 / 移出自救）
    if (clearBlockNum.value >= totalBlockNum.value) {
      gameStatus.value = 3;
    } else if (slotBlocks.length >= config.slotNum) {
      gameStatus.value = 2;
    }
  };

  // region 技能

  /**
   * 洗牌
   *
   * @desc 随机重洗所有仍处于正常状态的块的图案。
   *       只换类型、不动坐标 / 叠放次序 / 遮挡关系，因此可点击数量与
   *       遮挡结构保持不变；槽内与已消除块不参与。
   */
  const doShuffle = () => {
    const activeBlocks = allBlocks.filter((block) => block.status === 0);
    if (activeBlocks.length < 2) {
      return;
    }
    const shuffledTypes = shuffleArray(activeBlocks.map((block) => block.type));
    activeBlocks.forEach((block, index) => {
      block.type = shuffledTypes[index];
    });
    // 刷新图案文案（坐标 / 关系未变，无需 rebuild）
    syncViews();
  };

  /**
   * 破坏
   *
   * @desc 直接消除层级棋盘上第一组凑齐合成数的同类型块。
   *       整组直接从棋盘标记消除并计入进度，不经过槽位，
   *       因此不会与槽内同类型块互相误消，也不受槽满影响；
   *       消除后统一重建遮挡关系，周围块立即解锁。
   */
  const doBroke = () => {
    if (gameStatus.value === 3) {
      return;
    }
    const typeGroups = new Map<string, BlockType[]>();
    let targetGroup: BlockType[] | null = null;

    for (const block of levelBlocks) {
      if (block.status !== 0) {
        continue;
      }
      let group = typeGroups.get(block.type);
      if (!group) {
        group = [];
        typeGroups.set(block.type, group);
      }
      group.push(block);
      if (!targetGroup && group.length >= config.composeNum) {
        targetGroup = group.slice(0, config.composeNum);
      }
    }

    if (!targetGroup) {
      return;
    }

    // 整组标记消除、计入进度并清理可能存在的历史记录
    targetGroup.forEach((block) => {
      block.status = 2;
      clearBlockNum.value += 1;
      removeUndoRecords(block.id);
    });

    rebuildRelations();
    syncViews();

    if (clearBlockNum.value >= totalBlockNum.value) {
      gameStatus.value = 3;
    }
  };

  /**
   * 撤回
   *
   * @desc 撤销最近一次仍在槽位中的点击：
   *       层级块回到点击前的原始坐标与原叠放次序（坐标 / stackOrder
   *       在入槽期间从未被修改），随机块回到原随机区队首；
   *       随后全量重建遮挡关系，被撤回块与周围块的可点击状态完全真实。
   */
  const doRevert = () => {
    // 从栈顶向下找到最近一个仍在槽内的有效记录，顺带丢弃失配的陈旧记录
    let entry: UndoEntry | undefined;
    while (undoStack.length > 0) {
      const candidate = undoStack[undoStack.length - 1];
      const live =
        candidate.block.status === 1 &&
        slotBlocks.some((slotBlock) => slotBlock.id === candidate.block.id);
      if (live) {
        entry = undoStack.pop();
        break;
      }
      undoStack.pop();
    }
    if (!entry) {
      return;
    }

    const block = rawBlock(entry.block);
    const slotIndex = slotBlocks.findIndex((item) => item.id === block.id);
    if (slotIndex < 0) {
      return;
    }

    // 从槽位权威数组移除并恢复正常状态
    slotBlocks.splice(slotIndex, 1);
    block.status = 0;

    if (entry.kind === "random" && entry.randomIdx >= 0) {
      // 随机块放回原随机区队首，恢复整摞顺序
      const area = randomAreas[entry.randomIdx];
      if (area) {
        randomAreas[entry.randomIdx] = [block, ...area];
      }
    }
    // 层级块无需额外登记：rebuildRelations 从 levelBlocks 中
    // 收集 status === 0 的块，其原坐标 / stackOrder 始终保留

    // 槽位腾出空间后，失败态可被撤回救活
    if (gameStatus.value === 2) {
      gameStatus.value = 1;
    }

    rebuildRelations();
    syncViews();
    syncOpHistory();
  };

  /**
   * 移出
   *
   * @desc 把槽位中最早的一块（紧凑前缀 [0]）移回层级棋盘：
   *       分配合法坐标并赋予当前最高叠放次序（置于顶层），
   *       加入权威层级列表后全量重建关系，因此它与相邻块的
   *       压住 / 被挡关系及可点击状态始终与实际层级一致。
   */
  const doRemove = () => {
    if (slotBlocks.length === 0) {
      return;
    }
    const block = slotBlocks.shift() as BlockType;
    block.status = 0;

    // 该块已离开槽位，其点击记录不再可撤回，同步清理历史避免错位
    removeUndoRecords(block.id);

    // 放到棋盘合法锚点（与原算法相同的随机范围 0 ~ 21）
    block.x = Math.floor(Math.random() * (boxWidthNum - 2));
    block.y = Math.floor(Math.random() * (boxHeightNum - 2));
    // 移回的块置于全局最顶层，保证视觉层级与遮挡方向一致
    block.stackOrder = nextStackOrder++;
    block.origin = "level";

    if (!levelBlocks.some((item) => item.id === block.id)) {
      levelBlocks.push(block);
    }

    // 腾出槽位后，失败态可被移出救活
    if (gameStatus.value === 2) {
      gameStatus.value = 1;
    }

    rebuildRelations();
    syncViews();
  };

  /**
   * 圣光
   *
   * @desc 开启后，下一次生效的点击可以无视遮挡直接取走被锁住的块；
   *       点击通过守卫后自动消耗（重复点击按钮只是保持开启）
   */
  const doHolyLight = () => {
    isHolyLight.value = true;
  };

  /**
   * 透视
   *
   * @desc 切换是否可以看到随机区被压住的块图案（纯展示开关，不影响状态）
   */
  const doSeeRandom = () => {
    canSeeRandom.value = !canSeeRandom.value;
  };

  // endregion

  return {
    gameStatus,
    levelBlocksVal,
    randomBlocksVal,
    slotAreaVal,
    widthUnit,
    heightUnit,
    currSlotNum,
    opHistory,
    totalBlockNum,
    clearBlockNum,
    isHolyLight,
    canSeeRandom,
    // 权威状态访问器，便于浏览器自动化 / 外部一致性校验读取不变量
    getAllBlocks: () => allBlocks,
    getLevelBlocks: () => levelBlocks,
    getRandomAreas: () => randomAreas,
    getSlotBlocks: () => slotBlocks,
    getUndoStack: () => undoStack,
    // 重新派生遮挡关系（供外部校验 / 特殊坐标调整后调用；正常操作均已内部触发）
    rebuildRelations,
    doClickBlock,
    doStart,
    doShuffle,
    doBroke,
    doRemove,
    doRevert,
    doHolyLight,
    doSeeRandom,
  };
};

export default useGame;
