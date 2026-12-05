"use client";

import { useState } from "react";
import { CalendarDays, Compass, MapPin, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { BudgetLevel, TravelRequest } from "@/lib/types";

const HOT_CITIES = ["北京", "上海", "杭州", "成都", "三亚", "大理", "西安", "青岛"];

const BUDGETS: { value: BudgetLevel; label: string; desc: string }[] = [
  { value: "economy", label: "经济型", desc: "青旅/拼车，精打细算" },
  { value: "comfort", label: "舒适型", desc: "品质酒店，体验均衡" },
  { value: "luxury", label: "豪华型", desc: "高星酒店，深度体验" },
];

const COMPANIONS = ["独自出行", "情侣出行", "朋友结伴", "家庭亲子", "商务差旅"];

const PREFERENCES = [
  "自然风光",
  "历史文化",
  "美食之旅",
  "休闲度假",
  "城市漫步",
  "拍照打卡",
  "购物血拼",
  "冒险刺激",
];

interface TravelFormProps {
  onSubmit: (req: TravelRequest) => void;
  disabled?: boolean;
}

export function TravelForm({ onSubmit, disabled }: TravelFormProps) {
  const [destination, setDestination] = useState("");
  const [travelDate, setTravelDate] = useState("");
  const [days, setDays] = useState("3");
  const [budget, setBudget] = useState<BudgetLevel>("comfort");
  const [companions, setCompanions] = useState<string[]>([]);
  const [preferences, setPreferences] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const handleSubmit = () => {
    if (!destination.trim()) {
      setError("请先填写旅游目的地");
      return;
    }
    setError("");
    onSubmit({
      destination: destination.trim(),
      days: Number(days) || 3,
      travelDate: travelDate || undefined,
      budget,
      companions,
      preferences,
      note: note.trim() || undefined,
    });
  };

  return (
    <Card className="border-[#E8E1D5] bg-white/90 shadow-[0_8px_40px_rgba(44,42,38,0.06)]">
      <CardHeader className="gap-1.5">
        <CardTitle className="font-serif text-2xl text-[#2C2A26]">
          填写你的旅行心愿
        </CardTitle>
        <CardDescription className="text-[#8A8378]">
          告诉我们你想怎么玩，剩下的交给「旅迹」规划师
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* 目的地 */}
        <div className="space-y-2.5">
          <Label className="flex items-center gap-1.5 text-sm font-medium text-[#2C2A26]">
            <MapPin className="size-4 text-[#E8833A]" />
            目的地 <span className="text-[#E8833A]">*</span>
          </Label>
          <Input
            placeholder="例如：大理、东京、巴黎……"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            className="border-[#E8E1D5] bg-white focus-visible:border-[#E8833A] focus-visible:ring-[#E8833A]/20"
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {HOT_CITIES.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => setDestination(city)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  destination === city
                    ? "border-[#E8833A] bg-[#E8833A]/10 text-[#C06A24]"
                    : "border-[#E8E1D5] bg-white text-[#8A8378] hover:border-[#E8833A]/50 hover:text-[#2C2A26]"
                }`}
              >
                {city}
              </button>
            ))}
          </div>
        </div>

        {/* 时间 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="flex items-center gap-1.5 text-sm font-medium text-[#2C2A26]">
              <CalendarDays className="size-4 text-[#E8833A]" />
              出发日期（选填）
            </Label>
            <Input
              type="date"
              value={travelDate}
              onChange={(e) => setTravelDate(e.target.value)}
              className="border-[#E8E1D5] bg-white focus-visible:border-[#E8833A] focus-visible:ring-[#E8833A]/20"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium text-[#2C2A26]">游玩天数</Label>
            <Select value={String(days)} onValueChange={(v) => setDays(v)}>
              <SelectTrigger className="w-full border-[#E8E1D5] bg-white focus-visible:border-[#E8833A] focus-visible:ring-[#E8833A]/20">
                <SelectValue placeholder="选择天数" />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: 14 }, (_, i) => i + 1).map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {d} 天
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* 预算 */}
        <div className="space-y-2.5">
          <Label className="flex items-center gap-1.5 text-sm font-medium text-[#2C2A26]">
            <Wallet className="size-4 text-[#E8833A]" />
            预算档位
          </Label>
          <RadioGroup
            value={budget}
            onValueChange={(v) => setBudget(v as BudgetLevel)}
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {BUDGETS.map((b) => (
              <label
                key={b.value}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors ${
                  budget === b.value
                    ? "border-[#E8833A] bg-[#E8833A]/5"
                    : "border-[#E8E1D5] bg-white hover:border-[#E8833A]/40"
                }`}
              >
                <RadioGroupItem value={b.value} id={`budget-${b.value}`} className="mt-0.5" />
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium text-[#2C2A26]">{b.label}</span>
                  <span className="block text-xs text-[#8A8378]">{b.desc}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </div>

        {/* 同行人 */}
        <div className="space-y-2.5">
          <Label className="flex items-center gap-1.5 text-sm font-medium text-[#2C2A26]">
            <Users className="size-4 text-[#E8833A]" />
            同行人（可多选）
          </Label>
          <div className="flex flex-wrap gap-2">
            {COMPANIONS.map((c) => (
              <label
                key={c}
                className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  companions.includes(c)
                    ? "border-[#33514A] bg-[#33514A] text-white"
                    : "border-[#E8E1D5] bg-white text-[#5C564C] hover:border-[#33514A]/50"
                }`}
              >
                <Checkbox
                  checked={companions.includes(c)}
                  onCheckedChange={() => setCompanions(toggle(companions, c))}
                  className={
                    companions.includes(c)
                      ? "border-white data-[state=checked]:bg-white data-[state=checked]:text-[#33514A]"
                      : undefined
                  }
                />
                {c}
              </label>
            ))}
          </div>
        </div>

        {/* 偏好 */}
        <div className="space-y-2.5">
          <Label className="flex items-center gap-1.5 text-sm font-medium text-[#2C2A26]">
            <Compass className="size-4 text-[#E8833A]" />
            旅行偏好（可多选）
          </Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PREFERENCES.map((p) => (
              <label
                key={p}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-2 text-sm transition-colors ${
                  preferences.includes(p)
                    ? "border-[#E8833A] bg-[#E8833A]/5 text-[#2C2A26]"
                    : "border-[#E8E1D5] bg-white text-[#5C564C] hover:border-[#E8833A]/40"
                }`}
              >
                <Checkbox
                  checked={preferences.includes(p)}
                  onCheckedChange={() => setPreferences(toggle(preferences, p))}
                />
                {p}
              </label>
            ))}
          </div>
        </div>

        {/* 备注 */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-[#2C2A26]">
            补充说明（选填）
          </Label>
          <Textarea
            placeholder="例如：带父母出行希望节奏慢一点 / 想避开人流高峰 / 对海鲜过敏……"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-20 border-[#E8E1D5] bg-white focus-visible:border-[#E8833A] focus-visible:ring-[#E8833A]/20"
          />
        </div>

        {error ? (
          <p className="text-sm text-[#C0392B]">{error}</p>
        ) : null}

        <Button
          onClick={handleSubmit}
          disabled={disabled}
          size="lg"
          className="w-full bg-[#E8833A] py-6 text-base font-medium text-white shadow-[0_6px_20px_rgba(232,131,58,0.35)] transition-all hover:bg-[#D97528] disabled:opacity-60"
        >
          {disabled ? "规划师正在为你设计行程…" : "生成我的旅行方案"}
        </Button>
      </CardContent>
    </Card>
  );
}