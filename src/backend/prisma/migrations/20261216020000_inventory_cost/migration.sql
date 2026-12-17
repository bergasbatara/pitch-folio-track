-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "inventoryAsOf" TIMESTAMP(3),
ADD COLUMN     "inventoryValue" DECIMAL(20,0);

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "costOfGoods" INTEGER;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "inventoryCost" INTEGER;

-- Never infer historical costs from the editable catalogue price.
UPDATE "Product" SET "inventoryValue" = 0 WHERE "stock" = 0;
ALTER TABLE "Product" ADD CONSTRAINT "Product_nonnegative_value" CHECK ("inventoryValue" >= 0);
