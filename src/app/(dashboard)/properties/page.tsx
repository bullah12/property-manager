import type { Metadata } from "next";
import { Suspense } from "react";
import { PropertiesScreen } from "./properties-screen";

export const metadata: Metadata = { title: "Properties" };

export default function PropertiesPage() {
  return (
    <Suspense>
      <PropertiesScreen />
    </Suspense>
  );
}
