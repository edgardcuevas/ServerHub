import { Link, useNavigate } from "react-router-dom";
import { logout } from "../../services/authService";
import Button from "../ui/Button";

function AppShell({ children }) {
  const navigate = useNavigate();

  async function cerrarSesion() {

    try {
      await logout();
    } finally {
      navigate("/login", { replace: true });
    }

  }

  return (
    <div className="shell">
      <header className="shell__topbar">
        <div className="shell__brand">
          <span className="shell__brand-mark" />
          ServerHub
        </div>

        <nav className="shell__nav">
          <Link to="/dashboard">Dashboard</Link>
          <Link to="/settings/notifications">Notificaciones</Link>
        </nav>

        <Button variant="ghost" onClick={cerrarSesion}>
          Cerrar sesión
        </Button>
      </header>

      <div className="shell__content">{children}</div>
    </div>
  );
}

export default AppShell;
