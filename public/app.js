let currentRole = localStorage.getItem('gatepass_role');

document.addEventListener('DOMContentLoaded', () => {
    // Session Guard: If no role session context exists, bounce out to the login interface
    if (!currentRole) {
        window.location.href = '/login.html';
        return;
    }

    loadMaterialMasterDropdown();
    enforceActiveRoleUI(currentRole); 
    refreshSystemData();

    // Module 2 Request Handler
    document.getElementById('gatePassForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (currentRole !== "Department User") {
            alert("🔒 Access Denied: Only a Department User can raise a gate pass request!");
            return;
        }

        const payload = {
            material_id: document.getElementById('material_select').value,
            quantity: parseInt(document.getElementById('quantity').value),
            pass_type: document.getElementById('pass_type').value,
            return_date: document.getElementById('return_date').value,
            purpose: document.getElementById('purpose').value
        };

        const response = await fetch('/api/passes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (response.ok) {
            document.getElementById('gatePassForm').reset();
            handlePassTypeRules('Returnable');
            refreshSystemData();
            alert("Pass Created successfully! Use a login ID containing 'admin' to approve it.");
        }
    });
});

// Enforce workspace state configurations based on current tracking session role
function enforceActiveRoleUI(selectedRole) {
    const badge = document.getElementById('active_role_badge');
    badge.innerText = selectedRole;
    
    const deptWork = document.getElementById('workspace_department');
    const adminWork = document.getElementById('workspace_admin');
    const securityWork = document.getElementById('workspace_security');

    // Reset view bounds to basic protection states
    deptWork.style.opacity = "0.3"; deptWork.style.pointerEvents = "none";
    adminWork.style.opacity = "0.3"; adminWork.style.pointerEvents = "none";
    securityWork.style.opacity = "0.3"; securityWork.style.pointerEvents = "none";

    // Re-engage interactive UI layers based on assigned classification context
    if (selectedRole === 'Department User') {
        deptWork.style.opacity = "1"; deptWork.style.pointerEvents = "auto";
        badge.className = "bg-orange-600 text-white font-mono font-bold text-xs px-3 py-1 rounded uppercase tracking-wider";
    } else if (selectedRole === 'Admin') {
        adminWork.style.opacity = "1"; adminWork.style.pointerEvents = "auto";
        badge.className = "bg-emerald-600 text-white font-mono font-bold text-xs px-3 py-1 rounded uppercase tracking-wider";
    } else if (selectedRole === 'Security Officer') {
        securityWork.style.opacity = "1"; securityWork.style.pointerEvents = "auto";
        badge.className = "bg-blue-600 text-white font-mono font-bold text-xs px-3 py-1 rounded uppercase tracking-wider";
    }
}

function handleLogOutSession() {
    localStorage.removeItem('gatepass_role');
    window.location.href = '/login.html';
}

function handlePassTypeRules(typeValue) {
    const el = document.getElementById('return_date_container');
    if (typeValue === 'Non-Returnable') {
        el.style.display = 'none';
        document.getElementById('return_date').value = '';
    } else {
        el.style.display = 'block';
    }
}

async function loadMaterialMasterDropdown() {
    try {
        const res = await fetch('/api/materials');
        const items = await res.json();
        document.getElementById('material_select').innerHTML = items.map(m => 
            `<option value="${m.material_id}">${m.material_id} - ${m.material_name} [${m.category}]</option>`
        ).join('');
    } catch (err) {
        console.error("Master registry data extraction failure:", err);
    }
}

function refreshSystemData() {
    updateMetricsDashboard();
    fetchAndRoutePassLogs();
}

async function updateMetricsDashboard() {
    try {
        const res = await fetch('/api/dashboard/metrics');
        const stats = await res.json();
        
        document.getElementById('stat_total').innerText = stats.total;
        document.getElementById('stat_pending').innerText = stats.pending;
        document.getElementById('stat_approved').innerText = stats.approved;
        document.getElementById('stat_exited').innerText = stats.exited;
        document.getElementById('stat_returned').innerText = stats.returned;
    } catch (err) {
        console.error("Dashboard connection error:", err);
    }
}

async function fetchAndRoutePassLogs() {
    try {
        const res = await fetch('/api/passes');
        const data = await res.json();

        const approvalView = document.getElementById('approvalContainer');
        const securityView = document.getElementById('securityContainer');

        const approvalPendingQueue = data.filter(p => p.status === 'Pending' || p.status === 'Approved' || p.status === 'Rejected');
        const securityCheckpointQueue = data.filter(p => p.status === 'Approved' || p.status === 'Exited' || p.status === 'Returned');

        // Render Module 3 Admin view cards
        if (approvalPendingQueue.length === 0) {
            approvalView.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">No active desk actions currently logged.</p>`;
        } else {
            approvalView.innerHTML = approvalPendingQueue.map(pass => {
                let badgeStyle = "bg-amber-100 text-amber-800";
                if(pass.status === 'Approved') badgeStyle = "bg-emerald-100 text-emerald-800";
                if(pass.status === 'Rejected') badgeStyle = "bg-rose-100 text-rose-800";

                let controls = `<span class="text-slate-400 italic text-[11px]">Action Completed</span>`;
                if (pass.status === 'Pending' && currentRole === 'Admin') {
                    controls = `
                        <button onclick="executeAction(${pass.id}, 'Approved')" class="bg-emerald-600 text-white px-2 py-1 rounded font-medium hover:bg-emerald-700">Approve</button>
                        <button onclick="executeAction(${pass.id}, 'Rejected')" class="bg-rose-600 text-white px-2 py-1 rounded font-medium hover:bg-rose-700">Reject</button>
                    `;
                } else if (pass.status === 'Pending') {
                    controls = `<span class="text-amber-600 font-medium italic text-[11px]">Awaiting Admin Action</span>`;
                }

                return `
                    <div class="border rounded-lg p-3 bg-slate-50 flex justify-between items-center text-xs">
                        <div>
                            <div class="flex items-center space-x-2 font-mono mb-1">
                                <span class="font-bold text-slate-900">${pass.pass_number}</span>
                                <span class="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${badgeStyle}">${pass.status}</span>
                            </div>
                            <p class="font-semibold text-slate-700">${pass.material_name} (Qty: ${pass.quantity})</p>
                            <p class="text-slate-400 text-[11px]">Purpose: ${pass.purpose}</p>
                        </div>
                        <div class="flex space-x-2">${controls}</div>
                    </div>
                `;
            }).join('');
        }

        // Render Module 4 Security gate check views
        if (securityCheckpointQueue.length === 0) {
            securityView.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">Awaiting authorized clearance documents.</p>`;
        } else {
            securityView.innerHTML = securityCheckpointQueue.map(pass => {
                let actionMarkup = '';
                let timestampLogs = '';

                if (pass.status === 'Approved') {
                    if (currentRole === 'Security Officer') {
                        actionMarkup = `<button onclick="executeAction(${pass.id}, 'Exited')" class="bg-blue-600 text-white px-2.5 py-1 rounded font-medium hover:bg-blue-700">Verify Exit</button>`;
                    } else {
                        actionMarkup = `<span class="text-slate-400 text-[11px]">Awaiting Gate Exit</span>`;
                    }
                } else if (pass.status === 'Exited') {
                    timestampLogs = `<p class="text-[10px] text-orange-600 font-mono font-semibold">⚡ Plant Exit Registered: ${pass.security_exit_time}</p>`;
                    if (pass.pass_type === 'Returnable') {
                        if (currentRole === 'Security Officer') {
                            actionMarkup = `<button onclick="executeAction(${pass.id}, 'Returned')" class="bg-slate-800 text-white px-2.5 py-1 rounded font-medium hover:bg-slate-900">Verify Return</button>`;
                        } else {
                            actionMarkup = `<span class="text-indigo-600 font-medium text-[11px]">In Transit Outbound</span>`;
                        }
                    } else {
                        actionMarkup = `<span class="text-slate-400 italic text-[11px]">NRGP Archived</span>`;
                    }
                } else if (pass.status === 'Returned') {
                    timestampLogs = `
                        <p class="text-[10px] text-slate-500 font-mono">Outbound: ${pass.security_exit_time}</p>
                        <p class="text-[10px] text-emerald-600 font-mono font-semibold">✓ Recovered Inward: ${pass.security_entry_time}</p>
                    `;
                    actionMarkup = `<span class="text-emerald-600 font-bold tracking-wide uppercase text-[10px]">Closed Entry</span>`;
                }

                return `
                    <div class="border rounded-lg p-3 bg-slate-50 flex justify-between items-center text-xs">
                        <div class="space-y-0.5">
                            <div class="flex items-center space-x-1.5 font-mono">
                                <span class="font-bold text-slate-900">${pass.pass_number}</span>
                                <span class="text-[9px] font-bold px-1 rounded bg-purple-100 text-purple-800 uppercase">${pass.pass_type}</span>
                            </div>
                            <p class="font-semibold text-slate-700">${pass.material_name} [x${pass.quantity}]</p>
                            ${timestampLogs}
                        </div>
                        <div>${actionMarkup}</div>
                    </div>
                `;
            }).join('');
        }

    } catch (err) {
        console.error("Error processing table logs alignment:", err);
    }
}

async function executeAction(id, actionName) {
    const res = await fetch(`/api/passes/${id}/action`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: actionName })
    });
    if (res.ok) {
        refreshSystemData();
    }
}