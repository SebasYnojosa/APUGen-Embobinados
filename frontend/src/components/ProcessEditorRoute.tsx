import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProcessEditorRoute() {
    const { canManageProcesses } = useAuth();

    if (!canManageProcesses) {
        return <Navigate to="/apus" replace />;
    }

    return <Outlet />;
}
