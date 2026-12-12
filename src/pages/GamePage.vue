<template>
  <div id="gamePage">
    <div class="game-header">
      <a-button style="margin-bottom: 8px" @click="doBack"> 返回</a-button>
      <a-button
        style="margin-bottom: 8px"
        type="primary"
        data-action="restart"
        @click="doRestart"
      >
        重开
      </a-button>
      <a-button style="margin-bottom: 8px">
        块数：{{ clearBlockNum }} / {{ totalBlockNum }}
      </a-button>
    </div>
    <!-- 失败提示（内联展示，不使用阻塞式 alert，避免快速操作 / 自动化探针被弹窗卡住） -->
    <a-row align="center">
      <div v-if="gameStatus === 2" class="lose-tip" data-status="lose">
        槽位已满，本局失败！可使用「撤回 /
        移出」腾出槽位自救，或点击「重开」开始新局。
      </div>
    </a-row>
    <!-- 胜利 -->
    <a-row align="center">
      <div v-if="gameStatus === 3" class="win-box" data-status="win">
        <h2>恭喜，你赢啦！🎉</h2>
        <img alt="程序员鱼皮" src="../assets/kunkun.png" />
        <my-ad style="margin-top: 16px" />
      </div>
    </a-row>
    <!-- 分层选块 -->
    <a-row align="center">
      <div v-show="gameStatus > 0" class="level-board">
        <div v-for="block in levelBlocksVal" :key="block.id">
          <div
            v-if="block.status === 0"
            class="block level-block"
            :class="{
              disabled: !isHolyLight && block.lowerThanBlocks.length > 0,
            }"
            :data-id="block.id"
            :data-stack-order="block.stackOrder"
            :data-block-status="block.status"
            :style="{
              zIndex: 100 + block.level,
              left: block.x * widthUnit + 'px',
              top: block.y * heightUnit + 'px',
            }"
            @click="() => doClickBlock(block)"
          >
            {{ block.type }}
          </div>
        </div>
      </div>
    </a-row>
    <!-- 随机选块 -->
    <a-row align="space-between" class="random-board">
      <div
        v-for="(randomBlock, index) in randomBlocksVal"
        :key="index"
        class="random-area"
      >
        <div
          v-if="randomBlock.length > 0"
          :data-id="randomBlock[0].id"
          class="block random-head"
          @click="() => doClickBlock(randomBlock[0], index)"
        >
          {{ randomBlock[0].type }}
        </div>
        <!-- 隐藏 -->
        <div
          v-for="num in Math.max(randomBlock.length - 1, 0)"
          :key="num"
          class="block disabled"
        >
          <span v-if="canSeeRandom">
            {{ randomBlock[num].type }}
          </span>
        </div>
      </div>
    </a-row>
    <!-- 槽位 -->
    <a-row v-if="slotAreaVal.length > 0" align="center" class="slot-board">
      <div
        v-for="(slotBlock, index) in slotAreaVal"
        :key="slotBlock ? `slot-${slotBlock.id}` : `empty-${index}`"
        class="block slot-cell"
        :data-slot-index="index"
        :data-id="slotBlock ? slotBlock.id : undefined"
      >
        {{ slotBlock?.type }}
      </div>
    </a-row>
    <!-- 技能 -->
    <div class="skill-board">
      <a-space wrap>
        <a-button size="small" data-action="revert" @click="doRevert">
          撤回
        </a-button>
        <a-button size="small" data-action="remove" @click="doRemove">
          移出
        </a-button>
        <a-button size="small" data-action="shuffle" @click="doShuffle">
          洗牌
        </a-button>
        <a-button size="small" data-action="broke" @click="doBroke">
          破坏
        </a-button>
        <a-button size="small" data-action="holy" @click="doHolyLight">
          圣光
        </a-button>
        <a-button size="small" data-action="see-random" @click="doSeeRandom">
          透视
        </a-button>
      </a-space>
    </div>
  </div>
</template>

<script setup lang="ts">
import useGame from "../core/game";
import { onMounted } from "vue";
import { useRouter } from "vue-router";
import MyAd from "../components/MyAd.vue";

const router = useRouter();

// 保留引擎实例引用：模板解构使用，同时挂载到 window 供浏览器自动化 /
// 外部校验读取权威状态与不变量
const game = useGame();

const {
  gameStatus,
  levelBlocksVal,
  randomBlocksVal,
  slotAreaVal,
  widthUnit,
  heightUnit,
  totalBlockNum,
  clearBlockNum,
  isHolyLight,
  canSeeRandom,
  doClickBlock,
  doStart,
  doShuffle,
  doBroke,
  doRemove,
  doRevert,
  doHolyLight,
  doSeeRandom,
} = game;

/**
 * 回上一页
 */
const doBack = () => {
  router.back();
};

/**
 * 重开一局：在同一引擎实例上完整重置为干净的新局
 */
const doRestart = () => {
  doStart();
};

onMounted(() => {
  // 暴露权威引擎，便于自动化探针读取方块 / 槽位 / 关系状态
  (window as unknown as { __game?: typeof game }).__game = game;
  doStart();
});
</script>

<style scoped>
#gamePage {
  padding-bottom: 24px;
}

.game-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.level-board {
  position: relative;
}

.level-block {
  position: absolute;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  cursor: pointer;
}

.random-board {
  margin-top: 8px;
}

.random-area {
  margin-top: 8px;
}

.slot-board {
  border: 10px solid saddlebrown;
  margin: 16px auto;
  width: fit-content;
  max-width: 100%;
}

.skill-board {
  text-align: center;
  margin-top: 8px;
}

.lose-tip {
  margin: 8px auto;
  padding: 8px 12px;
  max-width: 420px;
  color: #fff;
  background: #cf1322;
  border-radius: 6px;
  font-size: 14px;
  text-align: center;
}

.win-box {
  text-align: center;
}

.block {
  font-size: 28px;
  width: 42px;
  height: 42px;
  line-height: 42px;
  border: 1px solid #eee;
  background: white;
  text-align: center;
  vertical-align: top;
  display: inline-block;
  box-sizing: border-box;
}

.disabled {
  background: grey;
  cursor: not-allowed;
}
</style>
