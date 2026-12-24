// Tabs whose bill can open Product Master over itself (F9 / "new product" from the bill). A product saved there is
// put into the open bill. The bill tabs that share the sales or purchase bill form belong here.
export const PM_OVER_BILL_TABS = ["sales", "quotation", "delivery", "salesOrder", "purchase", "purchaseOrder", "goodsReceipt", "loosen", "bundle"];

export const pmOverBillTab = (tab) => PM_OVER_BILL_TABS.includes(tab);
