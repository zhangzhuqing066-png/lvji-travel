import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "旅迹 · 个性化旅游规划助手",
    template: "%s | 旅迹",
  },
  description:
    "旅迹是一款个性化旅游规划助手：结合你的预算、喜好与游玩时间，生成专属旅行方案（行程安排、景点推荐、预算分配），并提供目的地实时气温出行提醒。",
  keywords: [
    "旅游规划",
    "旅行助手",
    "行程安排",
    "景点推荐",
    "出行提醒",
    "天气预报",
    "个性化旅行方案",
  ],
  openGraph: {
    title: "旅迹 · 个性化旅游规划助手",
    description:
      "告诉我想去哪、怎么玩，为你量身定制一份贴合预算与喜好的旅行方案，并附上目的地实时气温出行提醒。",
    locale: "zh_CN",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}