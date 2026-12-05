/**
 * A/B 测试：按后台配置的流量占比把用户请求分流到不同模型。
 *
 * 规则（纯函数，便于单测与复用）：
 * - 只统计已启用的模型；
 * - 「主模型」（后台选定的生效模型）承接剩余流量：主模型权重 = 100 - 其他模型显式占比之和；
 * - 其他模型占比之和 ≥ 100 时，全部按比例归一化到 100（主模型权重为 0，相当于完全切流）；
 * - 只有 1 个启用模型、或所有占比均为 0 时，100% 走主模型。
 */

export interface TrafficCandidate {
  modelId: string;
  /** 显式配置的流量占比（0~100） */
  trafficPercent: number;
  /** 是否为后台选定的主模型 */
  isActive: boolean;
  /** 是否启用 */
  isEnabled: boolean;
}

export interface TrafficWeight {
  modelId: string;
  /** 解析后的实际权重（0~100，合计 100） */
  percent: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 解析各模型的实际流量权重 */
export function resolveTrafficWeights(
  candidates: TrafficCandidate[],
): TrafficWeight[] {
  const enabled = candidates.filter((item) => item.isEnabled);
  if (enabled.length === 0) return [];
  if (enabled.length === 1) {
    return [{ modelId: enabled[0].modelId, percent: 100 }];
  }

  const primary = enabled.find((item) => item.isActive) ?? enabled[0];
  const others = enabled.filter((item) => item.modelId !== primary.modelId);
  const explicitOthers = others
    .map((item) => ({
      modelId: item.modelId,
      percent: Math.min(Math.max(item.trafficPercent, 0), 100),
    }))
    .filter((item) => item.percent > 0);

  if (explicitOthers.length === 0) {
    return [{ modelId: primary.modelId, percent: 100 }];
  }

  const othersTotal = explicitOthers.reduce((sum, item) => sum + item.percent, 0);
  const primaryPercent = Math.max(0, 100 - othersTotal);

  if (othersTotal >= 100) {
    // 其他模型占比已满（或超额），按比例归一化到 100
    return explicitOthers.map((item) => ({
      modelId: item.modelId,
      percent: round2((item.percent / othersTotal) * 100),
    }));
  }

  return [
    { modelId: primary.modelId, percent: round2(primaryPercent) },
    ...explicitOthers.map((item) => ({
      modelId: item.modelId,
      percent: round2(item.percent),
    })),
  ];
}

/**
 * 按权重做加权随机选择。
 * @param random 0 <= random < 1 的随机数（外部注入，便于测试）
 */
export function pickModelByTraffic(
  weights: TrafficWeight[],
  random: number,
): string | null {
  if (weights.length === 0) return null;
  const total = weights.reduce((sum, item) => sum + item.percent, 0);
  if (total <= 0) return weights[0]?.modelId ?? null;

  const ratio = Math.min(Math.max(random, 0), 1);
  let cursor = ratio * total;
  for (const item of weights) {
    if (cursor < item.percent) return item.modelId;
    cursor -= item.percent;
  }
  return weights[weights.length - 1].modelId;
}
