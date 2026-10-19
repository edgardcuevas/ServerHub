import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getProfile } from "../../services/authService";

/**
 * La sesion vive en cookies httpOnly, asi que el frontend no
 * puede saber si hay sesion sin preguntar al backend. Hasta que
 * `/profile` responde no se pinta nada: redirigir antes haria
 * parpadear el login a un usuario con sesion valida.
 */
function ProtectedRoute({ children }) {

  const [estado, setEstado] = useState("cargando");

  useEffect(() => {

    let activo = true;

    getProfile().then((datos) => {

      if (!activo) return;

      setEstado(datos?.success ? "autenticado" : "anonimo");

    });

    return () => {
      activo = false;
    };

  }, []);

  if (estado === "cargando") return null;

  if (estado === "anonimo") {
    return <Navigate to="/login" replace />;
  }

  return children;

}

export default ProtectedRoute;
