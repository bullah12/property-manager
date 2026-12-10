"use client";

import { useViewMode } from "@/components/view-mode";
import { PropertiesList } from "./properties-list";
import { SimplePropertiesBoard } from "./simple-board";

export function PropertiesScreen() {
  const { isSimple } = useViewMode();
  return isSimple ? <SimplePropertiesBoard /> : <PropertiesList />;
}
