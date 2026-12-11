import { defineWorklet } from "../lib/defineWorklet";

export const functions = {
  linear(x: number) {
    return x;
  },
  easeInSine(x: number): number {
    return 1 - Math.cos((x * Math.PI) / 2);
  },
  easeOutSine(x: number): number {
    return Math.sin((x * Math.PI) / 2);
  },
  easeInOutSine(x: number): number {
    return -(Math.cos(Math.PI * x) - 1) / 2;
  },
  easeInQuad(x: number): number {
    return x * x;
  },
  easeOutQuad(x: number): number {
    return 1 - (1 - x) * (1 - x);
  },
  easeInOutQuad(x: number): number {
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  },
  easeInCubic(x: number): number {
    return x * x * x;
  },
  easeOutCubic(x: number): number {
    return 1 - Math.pow(1 - x, 3);
  },
  easeInOutCubic(x: number): number {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  easeInQuart(x: number): number {
    return x * x * x * x;
  },
  easeOutQuart(x: number): number {
    return 1 - Math.pow(1 - x, 4);
  },
  easeInOutQuart(x: number): number {
    return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
  },
  easeInQuint(x: number): number {
    return x * x * x * x * x;
  },
  easeOutQuint(x: number): number {
    return 1 - Math.pow(1 - x, 5);
  },
  easeInOutQuint(x: number): number {
    return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
  },
  easeInExpo(x: number): number {
    return x === 0 ? 0 : Math.pow(2, 10 * x - 10);
  },
  easeOutExpo(x: number): number {
    return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
  },
  easeInOutExpo(x: number): number {
    return x === 0
      ? 0
      : x === 1
        ? 1
        : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2
          : (2 - Math.pow(2, -20 * x + 10)) / 2;
  },
  easeInCirc(x: number): number {
    return 1 - Math.sqrt(1 - Math.pow(x, 2));
  },
  easeOutCirc(x: number): number {
    return Math.sqrt(1 - Math.pow(x - 1, 2));
  },
  easeInOutCirc(x: number): number {
    return x < 0.5
      ? (1 - Math.sqrt(1 - Math.pow(2 * x, 2))) / 2
      : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2;
  },
  easeInBack(x: number): number {
    const c1 = 1.70158;
    const c3 = c1 + 1;

    return c3 * x * x * x - c1 * x * x;
  },
  easeOutBack(x: number): number {
    const c1 = 1.70158;
    const c3 = c1 + 1;

    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  },
  easeInOutBack(x: number): number {
    const c1 = 1.70158;
    const c2 = c1 * 1.525;

    return x < 0.5
      ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
      : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
  },
  easeInElastic(x: number): number {
    const c4 = (2 * Math.PI) / 3;

    return x === 0
      ? 0
      : x === 1
        ? 1
        : -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * c4);
  },
  easeOutElastic(x: number): number {
    const c4 = (2 * Math.PI) / 3;

    return x === 0
      ? 0
      : x === 1
        ? 1
        : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * c4) + 1;
  },
  easeInOutElastic(x: number): number {
    const c5 = (2 * Math.PI) / 4.5;

    return x === 0
      ? 0
      : x === 1
        ? 1
        : x < 0.5
          ? -(Math.pow(2, 20 * x - 10) * Math.sin((20 * x - 11.125) * c5)) / 2
          : (Math.pow(2, -20 * x + 10) * Math.sin((20 * x - 11.125) * c5)) / 2 + 1;
  },
  easeInBounce(x: number): number {
    return 1 - this.easeOutBounce(1 - x);
  },
  easeOutBounce(x: number): number {
    const n1 = 7.5625;
    const d1 = 2.75;

    if (x < 1 / d1) {
      return n1 * x * x;
    } else if (x < 2 / d1) {
      return n1 * (x -= 1.5 / d1) * x + 0.75;
    } else if (x < 2.5 / d1) {
      return n1 * (x -= 2.25 / d1) * x + 0.9375;
    } else {
      return n1 * (x -= 2.625 / d1) * x + 0.984375;
    }
  },
  easeInOutBounce(x: number): number {
    return x < 0.5
      ? (1 - this.easeOutBounce(1 - 2 * x)) / 2
      : (1 + this.easeOutBounce(2 * x - 1)) / 2;
  }
} as const;

export type FunctionType = keyof typeof functions;

export default await defineWorklet({
  params: {
    value: {
      defaultValue: 0
    },
    frames: {
      defaultValue: 1000,
    }
  },
  functions,
  props: {
    type: 'linear'
  } as { type: FunctionType; },
  context: {
    // Первый блок после (пере)создания процессора: переход ещё ни разу не начинался.
    // Пока флаг снят, выход просто повторяет вход — никакого «остаточного» пандуса.
    initialized: false as boolean,
    fromValue: 0,
    toValue: 0,
    // Последнее фактически выданное значение — точка, с которой всегда продолжается переход.
    current: 0,
    // Сколько сэмплов текущего сегмента уже пройдено.
    times: 0,
  },
  options: {
    numberOfInputs: 0,
    numberOfOutputs: 1
  },
  loop(outL) {
    var { context: ctx, props, functions } = this;

    for (var i = 0; i < this.numFrames; i++) {
      var value = this.param('value', i);
      var count = this.param('frames', i);
      var func = functions[props.type] ?? functions.linear;

      // Битые настройки и нулевая/отрицательная длительность: мгновенное следование,
      // без деления на ноль, NaN и застревающего прогресса.
      if (!Number.isFinite(count) || !Number.isFinite(value) || count <= 1) {
        var safe = Number.isFinite(value) ? value : ctx.current;
        ctx.initialized = true;
        ctx.fromValue = safe;
        ctx.toValue = safe;
        ctx.current = safe;
        ctx.times = 0;
        outL[i] = safe;
        continue;
      }

      // Чистый старт: выходим из текущего значения входа без вступительного перехода.
      if (!ctx.initialized) {
        ctx.initialized = true;
        ctx.fromValue = value;
        ctx.toValue = value;
        ctx.current = value;
        ctx.times = 0;
        outL[i] = value;
        continue;
      }

      // Любое изменение цели (в т.ч. прямо посреди перехода) начинает новый сегмент
      // строго с последнего выданного значения — без скачка и отката.
      if (ctx.toValue !== value) {
        ctx.fromValue = ctx.current;
        ctx.toValue = value;
        ctx.times = 0;
      }

      if (ctx.times < count)
        ctx.times++;

      // Длительность могли укоротить на лету: не даём t выйти за [0, 1],
      // иначе кривая (особенно easeInBack/elastic) дала бы повторный заход и скачок.
      var time = ctx.times >= count ? 1 : ctx.times / count;
      var delta = func(time);

      ctx.current = ctx.fromValue + (ctx.toValue - ctx.fromValue) * delta;
      outL[i] = ctx.current;
    }
  }
});