import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getProfile } from "../../services/authService";

/**
 * Espejo de ProtectedRoute: con sesion valida no se debe poder
 * volver a `/login` o `/register`. Sin sesion, la peticion a
 * `/profile` responde 401 y no redirige porque ya estamos aca.
 */
function GuestRoute({ children }) {

  const [autenticado, setAutenticado] = useState(false);

  useEffect(() => {

    let activo = true;

    getProfile({ sinReintento: true }).then((datos) => {

      if (!activo) return;

      setAutenticado(Boolean(datos?.success));

    });

    return () => {
      activo = false;
    };

  }, []);

  if (autenticado) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;

}

export default GuestRoute;
