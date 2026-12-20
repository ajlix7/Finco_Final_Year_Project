import React from "react";
import { Link } from "react-router-dom";
import { NavLink } from "react-router-dom";
import { LogIn } from "lucide-react";
import Brand from "./Brand";
import { pages } from "../routes/navigation";
export default function Sidebar({ open, onClose }) {
  return (
    <aside className={open ? "open" : ""} onClick={onClose}>
      <Brand />
      <nav>
        {pages.map(([name, Icon], i) => (
          <NavLink key={name} to={i ? "/" + name.toLowerCase() : "/"}>
            <Icon />
            {name}
            {name === "Approvals" ? " (7)" : ""}
          </NavLink>
        ))}
      </nav>
      <Link to="/sign-in">
        <LogIn />
        Sign in
      </Link>
    </aside>
  );
}
