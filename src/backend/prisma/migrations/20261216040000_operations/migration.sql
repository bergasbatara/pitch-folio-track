-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "barcode" TEXT,
ADD COLUMN     "minimumStock" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "warehouses" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "billingItem" TEXT,
ADD COLUMN     "billingNumber" TEXT;

-- CreateTable
CREATE TABLE "StockEvent" (
    "id" SERIAL NOT NULL,
    "productId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "valueChange" INTEGER NOT NULL,
    "value" DECIMAL(20,0) NOT NULL,
    "actor" TEXT,

    CONSTRAINT "StockEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankMatch" (
    "lineId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "statementKey" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankMatch_pkey" PRIMARY KEY ("lineId")
);

-- CreateIndex
CREATE INDEX "StockEvent_productId_id_idx" ON "StockEvent"("productId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BankMatch_companyId_accountId_statementKey_key" ON "BankMatch"("companyId", "accountId", "statementKey");

-- CreateIndex
CREATE UNIQUE INDEX "Product_companyId_barcode_key" ON "Product"("companyId", "barcode");

-- AddForeignKey
ALTER TABLE "StockEvent" ADD CONSTRAINT "StockEvent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankMatch" ADD CONSTRAINT "BankMatch_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "JournalLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
