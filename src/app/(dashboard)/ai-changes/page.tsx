import type { Metadata } from "next";
import { AiChangesScreen } from "./ai-changes-screen";

export const metadata: Metadata = { title: "AI changes" };

export default function AiChangesPage() {
  return <AiChangesScreen />;
}
