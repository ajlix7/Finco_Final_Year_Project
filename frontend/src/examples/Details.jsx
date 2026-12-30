import React from "react";
import { Details } from "../components/UI";
export default function Summary() {
  return (
    <Details
      title="Claim details"
      rows={{
        Category: "Transport",
        Vendor: "Vendor B Logistics",
        Amount: "₦148,500",
      }}
    />
  );
}
