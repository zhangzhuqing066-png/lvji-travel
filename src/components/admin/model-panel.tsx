"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FlaskConical,
  PencilLine,
  Plus,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "@/components/admin/section-card";
import type { AdminModelInfo, AdminSettingsPayload } from "@/lib/types";

interface PriceDraft {
  input: string;
  output: string;
  traffic: string;
}

interface ModelFormState {
  displayName: string;
  baseUrl: string;
  apiKey: string;
  apiModel: string;
  inputPrice: string;
  outputPrice: string;
}

const EMPTY_FORM: ModelFormState = {
  displayName: "",
  baseUrl: "",
  apiKey: "",
  apiModel: "",
  inputPrice: "",
  outputPrice: "",
};

export function ModelPanel() {
  const router = useRouter();
  const [settings, setSettings] = useState<AdminSettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [activeModelId, setActiveModelId] = useState("");
  const [temperature, setTemperature] = useState(0.9);
  const [draft, setDraft] = useState<Record<string, PriceDraft>>({});
  const [enabledDraft, setEnabledDraft] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingModelId, setEditingModelId] = useState("");
  const [form, setForm] = useState<ModelFormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [testingModelId, setTestingModelId] = useState("");
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; text: string; pending?: boolean }>
  >({});

  const handleUnauthorized = useCallback(() => {
    router.replace("/admin/login");
  }, [router]);

  const loadSettings = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/admin/settings", { cache: "no-store" });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as AdminSettingsPayload;
        setSettings(data);
        setActiveModelId(data.activeModelId);
        setTemperature(data.temperature);
        const priceDrafts: Record<string, PriceDraft> = {};
        const enabled: Record<string, boolean> = {};
        for (const model of data.models) {
          priceDrafts[model.modelId] = {
            input: String(model.inputPricePerMillion),
            output: String(model.outputPricePerMillion),
            traffic: String(model.trafficPercent ?? 0),
          };
          enabled[model.modelId] = model.isEnabled;
        }
        setDraft(priceDrafts);
        setEnabledDraft(enabled);
      } catch {
        setError("模型配置加载失败，请稍后重试");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // 可调节分流配置：主模型承接剩余比例，其他启用模型通过滑块 / 输入框实时调节
  const trafficRows = useMemo(() => {
    if (!settings) {
      return { active: null, others: [], explicitTotal: 0, scale: 1, activePercent: 0 };
    }
    const enabledModels = settings.models.filter(
      (model) => enabledDraft[model.modelId] ?? model.isEnabled,
    );
    const active = enabledModels.find((model) => model.modelId === activeModelId) ?? null;
    const others = enabledModels
      .filter((model) => model.modelId !== activeModelId)
      .map((model) => {
        const raw = Number(draft[model.modelId]?.traffic ?? 0);
        return { model, value: Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0 };
      });
    const explicitTotal = others.reduce((sum, row) => sum + row.value, 0);
    return {
      active,
      others,
      explicitTotal,
      scale: explicitTotal > 100 ? 100 / explicitTotal : 1,
      activePercent: active ? Math.max(0, 100 - Math.min(explicitTotal, 100)) : 0,
    };
  }, [settings, enabledDraft, draft, activeModelId]);

  function setTraffic(modelId: string, next: number) {
    if (!Number.isFinite(next)) return;
    updateDraft(modelId, "traffic", String(Math.min(100, Math.max(0, Math.round(next)))));
  }

  function averageTraffic() {
    const count = trafficRows.others.length;
    if (count === 0) return;
    const base = Math.floor(100 / count);
    const remainder = 100 - base * count;
    setDraft((prev) => {
      const next = { ...prev };
      trafficRows.others.forEach((row, index) => {
        const fallback = prev[row.model.modelId] ?? {
          input: String(row.model.inputPricePerMillion),
          output: String(row.model.outputPricePerMillion),
          traffic: "0",
        };
        next[row.model.modelId] = {
          ...fallback,
          traffic: String(base + (index === 0 ? remainder : 0)),
        };
      });
      return next;
    });
  }

  function resetTraffic() {
    setDraft((prev) => {
      const next = { ...prev };
      trafficRows.others.forEach((row) => {
        const fallback = prev[row.model.modelId] ?? {
          input: String(row.model.inputPricePerMillion),
          output: String(row.model.outputPricePerMillion),
          traffic: "0",
        };
        next[row.model.modelId] = { ...fallback, traffic: "0" };
      });
      return next;
    });
  }

  function updateDraft(modelId: string, field: keyof PriceDraft, value: string) {
    setDraft((prev) => {
      const fallback = prev[modelId] ?? { input: "0", output: "0", traffic: "0" };
      return { ...prev, [modelId]: { ...fallback, [field]: value } };
    });
  }

  async function handleSave() {
    if (!settings || saving) return;
    if (enabledDraft[activeModelId] === false) {
      setSaveError("当前主模型处于停用状态，请先启用它或切换到其他模型");
      setSaveMessage("");
      return;
    }
    const trafficTotal = settings.models
      .filter((model) => model.modelId !== activeModelId)
      .filter((model) => enabledDraft[model.modelId] ?? model.isEnabled)
      .reduce((sum, model) => {
        const value = Number(draft[model.modelId]?.traffic ?? 0);
        return sum + (Number.isFinite(value) ? Math.max(0, value) : 0);
      }, 0);
    if (trafficTotal > 100) {
      setSaveError("A/B 分流占比之和不能超过 100%（主模型自动承接剩余流量）");
      setSaveMessage("");
      return;
    }
    setSaving(true);
    setSaveMessage("");
    setSaveError("");
    try {
      const models = settings.models.map((model: AdminModelInfo) => {
        const item = draft[model.modelId];
        return {
          modelId: model.modelId,
          inputPricePerMillion: item ? Number(item.input) : model.inputPricePerMillion,
          outputPricePerMillion: item ? Number(item.output) : model.outputPricePerMillion,
          isEnabled: enabledDraft[model.modelId] ?? model.isEnabled,
          trafficPercent: item ? Number(item.traffic) : model.trafficPercent,
        };
      });
      const response = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activeModelId, temperature, models }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSaveError(data.error ?? "保存失败");
        return;
      }
      setSaveMessage("配置已保存，下一次方案生成即刻按新分流策略生效");
      await loadSettings(true);
    } catch {
      setSaveError("保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingModelId("");
  }

  function startEditModel(model: AdminModelInfo) {
    setEditingModelId(model.modelId);
    setForm({
      displayName: model.displayName,
      baseUrl: model.baseUrl ?? "",
      apiKey: "",
      apiModel: model.apiModel ?? "",
      inputPrice: String(model.inputPricePerMillion),
      outputPrice: String(model.outputPricePerMillion),
    });
    setShowForm(true);
    setActionError("");
    setActionMessage("");
  }

  async function handleSubmitModel() {
    if (submitting) return;
    setActionError("");
    setActionMessage("");
    const isEdit = Boolean(editingModelId);
    const displayName = form.displayName.trim();
    const baseUrl = form.baseUrl.trim();
    const apiKey = form.apiKey.trim();
    const apiModel = form.apiModel.trim();
    const inputPrice = Number(form.inputPrice || "0");
    const outputPrice = Number(form.outputPrice || "0");

    if (!displayName) {
      setActionError("请填写模型的显示名称");
      return;
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      setActionError("请填写接口地址（以 http:// 或 https:// 开头）");
      return;
    }
    if (!isEdit && !apiKey) {
      setActionError("请填写该模型的 API Key");
      return;
    }
    if (!apiModel) {
      setActionError("请填写接口模型名（如 deepseek-chat）");
      return;
    }
    if (
      !Number.isFinite(inputPrice) ||
      inputPrice < 0 ||
      !Number.isFinite(outputPrice) ||
      outputPrice < 0
    ) {
      setActionError("输入 / 输出单价需为不小于 0 的数字");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/models", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isEdit ? { modelId: editingModelId } : {}),
          displayName,
          baseUrl,
          apiKey,
          apiModel,
          inputPricePerMillion: inputPrice,
          outputPricePerMillion: outputPrice,
        }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error ?? (isEdit ? "保存失败" : "接入失败"));
        return;
      }
      setActionMessage(
        isEdit
          ? `已保存「${displayName}」的接入信息，可点「测试」验证连通性`
          : `已接入模型「${displayName}」，可点「测试」验证后启用`,
      );
      resetForm();
      setShowForm(false);
      await loadSettings(true);
    } catch {
      setActionError(isEdit ? "保存失败，请稍后重试" : "接入失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteModel(model: AdminModelInfo) {
    const confirmed = window.confirm(
      `确定删除自定义模型「${model.displayName}」吗？该操作不可撤销。`,
    );
    if (!confirmed) return;
    setActionError("");
    setActionMessage("");
    try {
      const response = await fetch(
        `/api/admin/models?modelId=${encodeURIComponent(model.modelId)}`,
        { method: "DELETE" },
      );
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setActionError(data.error ?? "删除失败");
        return;
      }
      setActionMessage(`已删除模型「${model.displayName}」`);
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[model.modelId];
        return next;
      });
      await loadSettings(true);
    } catch {
      setActionError("删除失败，请稍后重试");
    }
  }

  async function handleTestModel(model: AdminModelInfo) {
    if (testingModelId) return;
    setActionError("");
    setTestingModelId(model.modelId);
    setTestResults((prev) => ({
      ...prev,
      [model.modelId]: { ok: true, text: "测试中…", pending: true },
    }));
    try {
      const response = await fetch("/api/admin/models/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: model.modelId, temperature }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        latencyMs?: number;
      };
      if (!response.ok) {
        setTestResults((prev) => ({
          ...prev,
          [model.modelId]: { ok: false, text: data.error ?? "测试失败" },
        }));
        return;
      }
      setTestResults((prev) => ({
        ...prev,
        [model.modelId]: data.ok
          ? { ok: true, text: `连通正常 · ${data.latencyMs ?? 0}ms` }
          : { ok: false, text: data.error ?? "模型不可用" },
      }));
    } catch {
      setTestResults((prev) => ({
        ...prev,
        [model.modelId]: { ok: false, text: "测试请求失败" },
      }));
    } finally {
      setTestingModelId("");
    }
  }

  if (loading) {
    return <p className="py-16 text-center text-sm text-[#8A8378]">正在加载模型配置…</p>;
  }

  if (!settings) {
    return (
      <div className="flex flex-col items-center gap-3 py-16">
        <p className="text-sm text-[#C2553F]">{error || "模型配置加载失败"}</p>
        <Button
          onClick={() => void loadSettings()}
          className="bg-[#33514A] text-white hover:bg-[#2A423C]"
        >
          重新加载
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] tracking-[0.2em] text-[#8A8378]">MODEL &amp; ROUTING</p>
          <h1 className="mt-1 font-serif text-2xl font-bold text-[#2C2A26]">模型 API 调用与配置</h1>
          <p className="mt-1.5 text-sm text-[#8A8378]">
            切换主模型、调整生成参数与计费单价；也可为其他模型分配流量占比，做 A/B 灰度测试。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSettings(true)}
            disabled={refreshing}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            刷新
          </Button>
          <Button
            onClick={() => void handleSave()}
            disabled={saving}
            className="bg-[#33514A] text-white hover:bg-[#2A423C]"
          >
            {saving ? "保存中…" : "保存配置"}
          </Button>
        </div>
      </header>

      {error ? (
        <p className="rounded-lg bg-[#FBEDE8] px-4 py-2 text-sm text-[#C2553F]">{error}</p>
      ) : null}

      <SectionCard
        title="主模型与生成参数"
        subtitle="主模型承接未被实验模型分流的全部流量"
        icon={<SlidersHorizontal className="h-4 w-4 text-[#33514A]" />}
      >
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-[#2C2A26]">当前主模型</Label>
            <Select value={activeModelId} onValueChange={setActiveModelId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择模型" />
              </SelectTrigger>
              <SelectContent>
                {settings.models
                  .filter((model) => model.isEnabled)
                  .map((model) => (
                    <SelectItem key={model.modelId} value={model.modelId}>
                      {model.displayName}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[#2C2A26]">生成温度 temperature</Label>
              <span className="font-mono text-sm tabular-nums text-[#E8833A]">
                {temperature.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={temperature}
              onChange={(event) => setTemperature(Number(event.target.value))}
              className="w-full accent-[#E8833A]"
            />
            <p className="text-xs text-[#8A8378]">
              越低越稳定保守，越高越发散有创意（建议 0.7 ~ 1.0）
            </p>
          </div>
        </div>

        {saveError ? (
          <p className="mt-4 rounded-lg bg-[#FBEDE8] px-3 py-2 text-sm text-[#C2553F]">{saveError}</p>
        ) : null}
        {saveMessage ? (
          <p className="mt-4 rounded-lg bg-[#EAF1EE] px-3 py-2 text-sm text-[#33514A]">{saveMessage}</p>
        ) : null}
      </SectionCard>

      <SectionCard
        title="A/B 分流预览"
        subtitle="为其他模型分配流量占比后，用户请求按比例随机分流；主模型承接剩余比例"
        icon={<Shuffle className="h-4 w-4 text-[#E8833A]" />}
        action={
          <span className="text-[11px] text-[#8A8378]">
            上次保存后的实际权重（以服务端为准）
          </span>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2.5">
            <p className="text-[11px] tracking-[0.18em] text-[#8A8378]">当前生效权重</p>
            {(settings.trafficPlan ?? []).length === 0 ? (
              <p className="text-sm text-[#8A8378]">暂未配置分流，全部流量走主模型</p>
            ) : (
              (settings.trafficPlan ?? []).map((item) => {
                const model = settings.models.find((row) => row.modelId === item.modelId);
                return (
                  <div key={item.modelId} className="flex items-center gap-3 text-sm">
                    <span className="w-32 shrink-0 truncate text-[#2C2A26]">
                      {model?.displayName ?? item.modelId}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F1EBDF]">
                      <div
                        className={`h-full rounded-full ${
                          model?.modelId === settings.activeModelId ? "bg-[#33514A]" : "bg-[#E8833A]"
                        }`}
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-[#2C2A26]">
                      {item.percent.toFixed(1)}%
                    </span>
                  </div>
                );
              })
            )}
          </div>
          <div className="space-y-3 rounded-xl border border-dashed border-[#E8E1D5] bg-[#FAF6EF]/70 p-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] tracking-[0.18em] text-[#8A8378]">调节分流（拖动或输入）</p>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 rounded-md px-2 text-[11px]"
                  onClick={averageTraffic}
                  disabled={trafficRows.others.length === 0}
                >
                  平均分配
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 rounded-md px-2 text-[11px] text-[#8A8378]"
                  onClick={resetTraffic}
                  disabled={trafficRows.others.length === 0}
                >
                  全部归零
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-sm">
              <span className="truncate text-[#2C2A26]">
                {trafficRows.active?.displayName ?? "主模型"}
                <span className="ml-1 text-[11px] text-[#8A8378]">（主模型）</span>
              </span>
              <span className="ml-2 shrink-0 text-xs font-medium tabular-nums text-[#33514A]">
                承接 {trafficRows.activePercent.toFixed(1)}%
              </span>
            </div>

            {trafficRows.others.length === 0 ? (
              <p className="text-sm text-[#8A8378]">暂无其他启用模型可参与 A/B 分流</p>
            ) : (
              trafficRows.others.map((row) => (
                <div key={row.model.modelId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate text-[#2C2A26]">{row.model.displayName}</span>
                    <span className="shrink-0 text-xs tabular-nums text-[#E8833A]">
                      实际 {(row.value * trafficRows.scale).toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={row.value}
                      onChange={(event) => setTraffic(row.model.modelId, Number(event.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-[#E8833A]"
                      aria-label={`${row.model.displayName} 流量占比`}
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={5}
                      value={row.value}
                      onChange={(event) => setTraffic(row.model.modelId, Number(event.target.value))}
                      className="h-7 w-16 rounded-md border border-[#E8E1D5] bg-white px-1.5 text-right text-xs tabular-nums text-[#2C2A26] outline-none focus:border-[#E8833A]"
                      aria-label={`${row.model.displayName} 流量占比数值`}
                    />
                    <span className="text-xs text-[#8A8378]">%</span>
                  </div>
                </div>
              ))
            )}

            <p
              className={`text-[11px] ${
                trafficRows.explicitTotal > 100 ? "text-[#C2553F]" : "text-[#8A8378]"
              }`}
            >
              实验模型合计 {trafficRows.explicitTotal}%
              {trafficRows.explicitTotal > 100
                ? "，超过 100% 将按比例归一化"
                : "，其余流量归主模型"}
            </p>
            <p className="text-[11px] leading-relaxed text-[#8A8378]">
              调节后点上方「保存配置」生效，可在「用户数据分析」与「成本与用量」中对比各模型表现。
            </p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="模型清单与单价"
        subtitle="单价用于 Token 成本核算（元 / 百万 tokens）；流量占比填 0 表示不参与分流"
      >
        <div className="overflow-x-auto rounded-xl border border-[#E8E1D5]">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-[#FAF6EF] text-left text-xs text-[#8A8378]">
              <tr>
                <th className="px-3 py-2 font-normal">模型</th>
                <th className="px-3 py-2 font-normal">输入价</th>
                <th className="px-3 py-2 font-normal">输出价</th>
                <th className="px-3 py-2 font-normal">流量占比 %</th>
                <th className="px-3 py-2 font-normal">启用</th>
                <th className="px-3 py-2 font-normal">操作</th>
              </tr>
            </thead>
            <tbody>
              {settings.models.map((model) => {
                const item = draft[model.modelId] ?? {
                  input: String(model.inputPricePerMillion),
                  output: String(model.outputPricePerMillion),
                  traffic: String(model.trafficPercent ?? 0),
                };
                const isActive = model.modelId === activeModelId;
                const test = testResults[model.modelId];
                return (
                  <tr key={model.modelId} className="border-t border-[#E8E1D5] align-top">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[#2C2A26]">
                        <span>{model.displayName}</span>
                        {isActive ? (
                          <span className="rounded bg-[#EAF1EE] px-1.5 py-0.5 text-[10px] text-[#33514A]">
                            主模型
                          </span>
                        ) : null}
                        {model.isCustom ? (
                          <span className="rounded bg-[#F6EEE2] px-1.5 py-0.5 text-[10px] text-[#B4692A]">
                            自定义
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-[10px] text-[#8A8378]">
                        {model.isCustom
                          ? `${model.apiModel || "—"} @ ${(model.baseUrl ?? "").replace(/^https?:\/\//i, "")}`
                          : model.modelId}
                      </div>
                      {model.isCustom && !model.hasApiKey ? (
                        <div className="mt-1 text-[10px] text-[#C2553F]">未配置 API Key，调用会失败</div>
                      ) : null}
                      {test ? (
                        <div
                          className={`mt-1 text-[10px] ${
                            test.pending
                              ? "text-[#8A8378]"
                              : test.ok
                                ? "text-[#33514A]"
                                : "text-[#C2553F]"
                          }`}
                        >
                          {test.text}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        value={item.input}
                        onChange={(event) => updateDraft(model.modelId, "input", event.target.value)}
                        inputMode="decimal"
                        className="h-8 w-20 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        value={item.output}
                        onChange={(event) => updateDraft(model.modelId, "output", event.target.value)}
                        inputMode="decimal"
                        className="h-8 w-20 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        value={item.traffic}
                        onChange={(event) => updateDraft(model.modelId, "traffic", event.target.value)}
                        inputMode="decimal"
                        disabled={isActive}
                        placeholder={isActive ? "剩余流量" : "0"}
                        aria-label={`${model.displayName} 流量占比`}
                        className="h-8 w-20 tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={enabledDraft[model.modelId] ?? model.isEnabled}
                        onChange={(event) =>
                          setEnabledDraft((prev) => ({
                            ...prev,
                            [model.modelId]: event.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-[#33514A]"
                        aria-label={`启用 ${model.displayName}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-[#33514A] hover:bg-[#EAF1EE]"
                          onClick={() => void handleTestModel(model)}
                          disabled={testingModelId === model.modelId}
                        >
                          <FlaskConical className="mr-1 h-3 w-3" />
                          测试
                        </Button>
                        {model.isCustom ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-[#2C2A26] hover:bg-[#F2EDE3]"
                              onClick={() => startEditModel(model)}
                              aria-label={`编辑 ${model.displayName}`}
                            >
                              <PencilLine className="mr-1 h-3 w-3" />
                              编辑
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-[#C2553F] hover:bg-[#FBEDE8]"
                              onClick={() => void handleDeleteModel(model)}
                              aria-label={`删除 ${model.displayName}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-3">
          {showForm ? (
            <div className="rounded-xl border border-dashed border-[#E8E1D5] bg-[#FAF6EF]/70 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-medium text-[#2C2A26]">
                  {editingModelId ? "编辑自定义模型" : "接入自定义模型"}
                </p>
                <p className="text-[11px] text-[#8A8378]">支持 OpenAI 兼容协议（/chat/completions）</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs text-[#2C2A26]">显示名称</Label>
                  <Input
                    value={form.displayName}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, displayName: event.target.value }))
                    }
                    placeholder="如 DeepSeek V3"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-[#2C2A26]">接口模型名（model）</Label>
                  <Input
                    value={form.apiModel}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, apiModel: event.target.value }))
                    }
                    placeholder="如 deepseek-chat"
                    className="h-8 font-mono text-xs"
                    disabled={Boolean(editingModelId)}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs text-[#2C2A26]">接口地址（Base URL）</Label>
                  <Input
                    value={form.baseUrl}
                    onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
                    placeholder="如 https://api.deepseek.com/v1"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs text-[#2C2A26]">API Key</Label>
                  <Input
                    value={form.apiKey}
                    onChange={(event) => setForm((prev) => ({ ...prev, apiKey: event.target.value }))}
                    type="password"
                    autoComplete="off"
                    placeholder={editingModelId ? "留空表示保持原 API Key 不变" : "sk-..."}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-[#2C2A26]">输入价（元 / 百万 tokens）</Label>
                  <Input
                    value={form.inputPrice}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, inputPrice: event.target.value }))
                    }
                    inputMode="decimal"
                    placeholder="1.0"
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-[#2C2A26]">输出价（元 / 百万 tokens）</Label>
                  <Input
                    value={form.outputPrice}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, outputPrice: event.target.value }))
                    }
                    inputMode="decimal"
                    placeholder="2.0"
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-[#8A8378]">
                  填好接口地址、API Key、接口模型名即可直接使用；单价用于成本核算
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowForm(false);
                      resetForm();
                      setActionError("");
                    }}
                  >
                    <X className="mr-1 h-3 w-3" />
                    取消
                  </Button>
                  <Button
                    size="sm"
                    className="bg-[#E8833A] text-white hover:bg-[#D97429]"
                    onClick={() => void handleSubmitModel()}
                    disabled={submitting}
                  >
                    {submitting ? "保存中…" : editingModelId ? "保存修改" : "确认接入"}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[#8A8378]">
                单价、流量占比与启用状态的修改需点右上角「保存配置」生效；接入 / 编辑 / 删除即时生效
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  resetForm();
                  setShowForm(true);
                }}
              >
                <Plus className="mr-1 h-3 w-3" />
                接入自定义模型
              </Button>
            </div>
          )}
        </div>

        {actionError ? (
          <p className="mt-3 rounded-lg bg-[#FBEDE8] px-3 py-2 text-xs text-[#C2553F]">{actionError}</p>
        ) : null}
        {actionMessage ? (
          <p className="mt-3 rounded-lg bg-[#EAF1EE] px-3 py-2 text-xs text-[#33514A]">{actionMessage}</p>
        ) : null}
      </SectionCard>
    </div>
  );
}
