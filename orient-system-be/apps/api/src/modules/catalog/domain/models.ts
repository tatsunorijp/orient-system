import type {
  InventoryUnit,
  mediaTypes,
} from "../../../../../../packages/catalog/values.ts";

interface CatalogEntity {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  version: number;
  createdAt: Date;
  lastUpdatedAt: Date;
  deletedAt: Date | null;
}

export type Category = CatalogEntity;

export interface Product extends CatalogEntity {
  subtitle: string | null;
  categoryId: string | null;
  imageKey: string | null;
  imageUrl: string | null;
  purchasePrice: number | null;
  salePrice: number | null;
  menu: MenuConfiguration | null;
  inventory: InventoryConfiguration | null;
}

export interface MenuConfiguration {
  isEnabled: boolean;
  isAvailable: boolean;
}

export interface InventoryConfiguration {
  isEnabled: boolean;
  unit: InventoryUnit;
  stockQuantity: number;
  minimumStock: number | null;
}

export interface MediaAsset {
  key: string;
  contentType: (typeof mediaTypes)[number];
  sizeBytes: number;
  createdByUserId: string;
  createdAt: Date;
}

export interface MenuOrder {
  orderVersion: number;
  lastUpdatedAt: Date;
}
