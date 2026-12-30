export const metrics = [
  ["Pending approvals", "7", "2 waiting over 3 days"],
  ["Flagged items", "4", "2 claims, 1 journal, 1 bill"],
  ["Customers owe", "₦840,000", "₦120,000 overdue"],
  ["Supplier payables", "₦320,000", "₦90,000 due this week"],
];
export const budget = {
  Sales: 92,
  Operations: 64,
  Admin: 41,
  Marketing: 28,
};
export const flags = [
  ["CLM-0142", "Claim", "₦148,500", "4× usual transport"],
  ["JE-0388", "Journal", "₦600,000", "Closed month"],
  ["CLM-0139", "Claim", "₦52,000", "Possible duplicate"],
  ["BILL-0071", "Bill", "₦310,000", "Bank details changed"],
];
export const activity = [
  ["09:42", "Line manager", "Approved", "CLM-0142"],
  ["09:15", "Bookkeeper", "Posted manual journal", "JE-0388"],
  ["08:50", "Bookkeeper", "Issued VAT invoice", "INV-0214"],
];
export const reasons = [
  "About 4× the usual transport claim of ₦35,000.",
  "First claim from this vendor.",
  "Just below the ₦150,000 approval limit.",
];
export const details = {
  "Staff member": "Staff A, Sales",
  Category: "Transport",
  "Expense date": "Sat, 12 Sep",
  Vendor: "Vendor B Logistics",
  Amount: "₦148,500",
  Purpose: "Client delivery trip",
};
export const historyRows = {
  "Line manager": "Approved · 14 Sep",
  "General manager": "Pending (you)",
  CEO: "Below threshold",
};
