import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { reconcile, type Snapshot } from './reconcile';
import { EMPTY_BALANCE, getCashFlowValues, getCogsValues } from './statementValues';
import { csv, xlsx } from './tableExport';
import type { JournalEntry } from '@/features/journals/types';

const range = {from:'2026-01-01',to:'2026-01-31'};
const accounts = [
  {id:'cash',code:'1001',type:'asset',name:'Kas',net:160},
  {id:'capital',code:'3001',type:'equity',name:'Modal',net:100},
  {id:'inventory',code:'1201',type:'asset',name:'Persediaan',net:0},
  {id:'sales',code:'4001',type:'revenue',name:'Penjualan',net:100},
  {id:'cost',code:'5002',type:'expense',name:'Biaya produk',net:40},
];
const entries: JournalEntry[] = [
  ['open',100,-100,0,0,0], ['buy',-40,0,40,0,0], ['sell',100,0,-40,-100,40],
].map(([id,...amounts]) => ({
  id:String(id), status:'posted', createdAt:range.from, updatedAt:range.from, date:range.from,
  lines: amounts.map((v,i) => ({id:String(id)+i,account:accounts[i],accountId:accounts[i].id,debit:Math.max(0,+v),credit:Math.max(0,-v)})),
}));
const snapshot: Snapshot = {
  report:{accounts, totals:{netCash:160,inventoryPurchases:40,revenue:100,expense:40,netProfit:60},
    openingMovements:{...EMPTY_BALANCE,cash:100,equityCapital:100}},
  opening:{asOf:'2025-12-31',categories:EMPTY_BALANCE},
  closing:{accounts,asOf:range.to,categories:{...EMPTY_BALANCE,cash:160,totalAssets:160,totalEquity:160,equityCapital:100,retainedEarnings:60}},
};

describe('statement reconciliation', () => {
  it('separates opening cash from profit and excludes drafts', () => {
    const result = reconcile(snapshot,[...entries,{...entries[2],status:'draft'}],range);
    expect(result.issues).toBe(0);
    expect(result.statements['Arus kas'].Operasi).toBe(60);
  });
  it('flags independent cash, inventory, balance and equity differences', () => {
    const changed = structuredClone(snapshot);
    Object.assign(changed.closing.categories,{cash:167,inventory:8,totalAssets:175,totalEquity:159});
    const checks = reconcile(changed,entries,range).statements.Rekonsiliasi;
    expect(checks['Kas neraca terhadap arus kas']).toBe(15);
    expect(checks['Mutasi persediaan terhadap HPP']).toBe(-8);
    expect(checks['Aset dikurangi liabilitas dan ekuitas']).toBe(16);
    expect(checks['Perubahan ekuitas di luar transaksi ekuitas terhadap laba']).toBe(-1);
  });
  it('does not invent HPP or include other income in sales', () => {
    const cost = getCogsValues({...snapshot.report,accounts:[{...accounts[3],code:'4002',net:20}]},EMPTY_BALANCE,EMPTY_BALANCE);
    expect(cost).toMatchObject({cogs:0,inventoryDifference:40,totalRevenue:80});
  });
  it('adds depreciation once and includes current liability movements', () => {
    const cash = getCashFlowValues({...snapshot.report,accounts:[
      {...accounts[4],code:'6001',name:'Penyusutan',net:10},
      {...accounts[2],code:'1401',name:'Akumulasi Penyusutan',net:10},
    ]}, EMPTY_BALANCE, {...EMPTY_BALANCE,cash:175,otherCurrentLiabilities:5});
    expect(cash.netOperatingCashFlow).toBe(75);
    expect(cash.cashDifference).toBe(0);
  });
});

it('preserves numeric spreadsheet cells and exports untrusted text as text', () => {
  const rows = [['=1+2','Kas & <Bank>',-500,'a,"b"']];
  expect(csv(rows)).toContain(`"'=1+2","Kas & <Bank>",-500,"a,""b"""`);
  const xml = strFromU8(unzipSync(xlsx(rows))['xl/worksheets/sheet1.xml']);
  expect(xml).toContain('<v>-500</v>');
  expect(xml).toContain('Kas &amp; &lt;Bank&gt;');
  expect(xml).not.toContain('<f>');
});
