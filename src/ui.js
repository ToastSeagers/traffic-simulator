import { groupEdgesIntoPhases, getPhaseGreenSeconds, setPhaseGreenSeconds } from './trafficLights.js';
import { LIMITS, validateNumber } from './validate.js';

export class UIManager {
    constructor(graph, renderer, mapManager) {
        this.graph = graph;
        this.renderer = renderer;
        this.mapManager = mapManager;
        /** Called after a map file has replaced the graph. Engine sets it to reset the run. */
        this.onGraphReplaced = () => {};
        /** Called when the user switches to Edit Mode. Engine sets it to pause the run. */
        this.onEnterEdit = () => {};

        // Modes: 'edit' or 'sim'
        this.mode = 'edit';
        this.editSubMode = 'select'; // 'select' or 'draw'
        
        // Edit mode state
        this.selectedNode = null; 
        this.selectedEdge = null; 
        this.drawingStartNode = null; // Used in 'draw' submode

        this.draggingNode = null;
        this.draggingControlPoint = null; 
        // The last Draw-mode click, so the second click of a double-click can be ignored.
        this.lastClickPixel = null;
        this.lastClickTime = 0;

        // DOM Elements
        this.btnEditMode = document.getElementById('btn-edit-mode');
        this.btnSimMode = document.getElementById('btn-sim-mode');
        this.editTools = document.getElementById('edit-tools');
        this.simTools = document.getElementById('sim-tools');
        
        // Edit Sub-modes
        this.btnToolSelect = document.getElementById('btn-tool-select');
        this.btnToolDraw = document.getElementById('btn-tool-draw');
        this.toolInstruction = document.getElementById('tool-instruction');

        // File Actions
        this.btnExport = document.getElementById('btn-export');
        this.btnImportTrigger = document.getElementById('btn-import-trigger');
        this.fileImport = document.getElementById('file-import');

        this.selectionDetails = document.getElementById('selection-details');
        
        // Node Properties
        this.nodeControls = document.getElementById('node-controls');
        this.inputNodeName = document.getElementById('node-name');
        this.inputNodeType = document.getElementById('node-type');
        this.nodeInflowContainer = document.getElementById('node-inflow-container');
        this.inputNodeInflowRate = document.getElementById('node-inflow-rate');
        this.nodePhasesContainer = document.getElementById('node-phases-container');
        this.btnUpdateNode = document.getElementById('btn-update-node');
        this.btnDeleteNode = document.getElementById('btn-delete-node');

        // Edge Properties
        this.edgeControls = document.getElementById('edge-controls');
        this.inputSpeedLimit = document.getElementById('speed-limit');
        this.inputEdgeDirection = document.getElementById('edge-direction');
        this.btnUpdateEdge = document.getElementById('btn-update-edge');
        this.btnDeleteEdge = document.getElementById('btn-delete-edge');

        // Readme Modal
        this.btnReadme = document.getElementById('btn-readme');
        this.readmeModal = document.getElementById('readme-modal');
        this.btnCloseModal = document.getElementById('btn-close-modal');
        this.readmeContent = document.getElementById('readme-content');

        this.initEventListeners();
        this.initMapEvents();
        // Make the starting state consistent (also turns double-click zoom off in Edit Mode).
        this.setMode('edit');
    }

    initEventListeners() {
        this.btnEditMode.addEventListener('click', () => this.setMode('edit'));
        this.btnSimMode.addEventListener('click', () => this.setMode('sim'));

        this.btnToolSelect.addEventListener('click', () => this.setEditSubMode('select'));
        this.btnToolDraw.addEventListener('click', () => this.setEditSubMode('draw'));

        // Save / Load
        this.btnExport.addEventListener('click', () => this.exportMap());
        this.btnImportTrigger.addEventListener('click', () => this.fileImport.click());
        this.fileImport.addEventListener('change', (e) => this.importMap(e));

        // Readme Modal
        this.btnReadme.addEventListener('click', () => this.openReadme());
        this.btnCloseModal.addEventListener('click', () => this.closeReadme());
        this.readmeModal.addEventListener('click', (e) => {
            if (e.target === this.readmeModal) {
                this.closeReadme();
            }
        });

        // A message under a field goes away as soon as the user edits that field.
        document.addEventListener('input', (e) => {
            if (e.target instanceof Element && e.target.matches('input[aria-invalid]')) this.clearFieldError(e.target);
        });

        // Edge properties
        this.btnUpdateEdge.addEventListener('click', () => this.updateSelectedEdge());
        this.btnDeleteEdge.addEventListener('click', () => this.deleteSelection());

        // Node properties
        this.inputNodeType.addEventListener('change', () => this.toggleNodePropertyFields());
        this.btnUpdateNode.addEventListener('click', () => this.updateSelectedNode());
        
        this.btnDeleteNode.addEventListener('click', () => this.deleteSelection());

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (this.mode !== 'edit') return;
            
            if (e.key === 'Escape') {
                this.clearSelection();
                this.drawingStartNode = null;
                this.renderer.draw();
                return;
            }

            // Typing, or a focused button or dropdown, must never delete the selection.
            if (e.target instanceof Element && e.target.closest('input, select, textarea, button, [contenteditable]')) return;
            if (!this.readmeModal.classList.contains('hidden')) return;

            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this.deleteSelection() && e.key === 'Backspace') {
                    // Old browsers treat Backspace as "back".
                    e.preventDefault();
                }
            }
        });
    }

    initMapEvents() {
        const map = this.mapManager.map;
        
        map.on('mousedown', (e) => {
            if (this.mode !== 'edit') return;
            const lat = e.latlng.lat;
            const lng = e.latlng.lng;

            if (this.editSubMode === 'select') {
                // Check if grabbing a node
                const clickedNode = this.renderer.findNodeAt(lat, lng);
                if (clickedNode) {
                    this.draggingNode = clickedNode;
                    map.dragging.disable();
                    return;
                }

                // Check if grabbing a control point
                const cp = this.renderer.findControlPointAt(lat, lng);
                if (cp) {
                    this.draggingControlPoint = cp;
                    map.dragging.disable();
                    return;
                }
            }
        });

        map.on('mousemove', (e) => {
            if (this.mode !== 'edit') return;

            // The button was released somewhere we did not hear about (outside the window, say).
            if ((this.draggingNode || this.draggingControlPoint) && (e.originalEvent.buttons & 1) === 0) {
                this.endDrag();
                return;
            }

            if (this.draggingNode) {
                this.draggingNode.lat = e.latlng.lat;
                this.draggingNode.lng = e.latlng.lng;
                this.graph.invalidateNode(this.draggingNode);
                this.renderer.draw();
            } else if (this.draggingControlPoint) {
                const { edge, index } = this.draggingControlPoint;
                edge.controlPoints[index].lat = e.latlng.lat;
                edge.controlPoints[index].lng = e.latlng.lng;
                this.graph.invalidateEdge(edge);
                // Update paired edge control points in reverse
                if (edge.pairedEdgeId) {
                    const paired = this.graph.edges.get(edge.pairedEdgeId);
                    if (paired && paired.controlPoints.length === edge.controlPoints.length) {
                        const pairedIdx = paired.controlPoints.length - 1 - index;
                        paired.controlPoints[pairedIdx].lat = e.latlng.lat;
                        paired.controlPoints[pairedIdx].lng = e.latlng.lng;
                        this.graph.invalidateEdge(paired);
                    }
                }
                this.renderer.draw();
            }
        });

        map.on('mouseup', () => this.endDrag());
        // Releasing the button over the panel, outside the page, or switching window must end the drag too.
        window.addEventListener('mouseup', () => this.endDrag());
        window.addEventListener('blur', () => this.endDrag());

        map.on('dblclick', (e) => {
            if (this.mode !== 'edit') return;

            if (this.editSubMode === 'select' && this.selectedEdge) {
                const clickedEdge = this.renderer.findEdgeAt(e.latlng.lat, e.latlng.lng);
                if (clickedEdge === this.selectedEdge || clickedEdge?.pairedEdgeId === this.selectedEdge.id) {
                    const edgeToUpdate = this.selectedEdge;
                    const index = this.renderer.findBestControlPointInsertion(edgeToUpdate, e.latlng.lat, e.latlng.lng);
                    edgeToUpdate.controlPoints.splice(index, 0, { lat: e.latlng.lat, lng: e.latlng.lng });
                    this.graph.invalidateEdge(edgeToUpdate);

                    if (edgeToUpdate.pairedEdgeId) {
                        const paired = this.graph.edges.get(edgeToUpdate.pairedEdgeId);
                        if (paired) {
                            const pairedIdx = paired.controlPoints.length - index;
                            paired.controlPoints.splice(pairedIdx, 0, { lat: e.latlng.lat, lng: e.latlng.lng });
                            this.graph.invalidateEdge(paired);
                        }
                    }
                    this.graph.notifyChanged();
                    this.renderer.draw();
                }
            }
        });
    }

    /**
     * Deletes the selected node or road. Asks first when it would remove a junction that has roads
     * or a two-way road; an unconnected node or a one-way road goes without a prompt.
     * Returns true when something was deleted.
     */
    deleteSelection() {
        const node = this.selectedNode;
        const edge = this.selectedEdge;
        if (!node && !edge) return false;

        // confirm() goes away once undo exists (UX-01).
        if (node) {
            const hasRoads = [...this.graph.edges.values()].some((e) => e.startNode === node || e.endNode === node);
            if (hasRoads && !window.confirm('Delete this node and the roads connected to it? This cannot be undone.')) return false;
        } else if (edge.pairedEdgeId && !window.confirm('Delete this two-way road, both directions? This cannot be undone.')) {
            return false;
        }

        // Clear the selection first: the engine may report a reset in the selection panel.
        this.clearSelection();
        if (node) {
            this.graph.removeNode(node);
        } else {
            // A two-way road goes in both directions.
            const paired = edge.pairedEdgeId ? this.graph.edges.get(edge.pairedEdgeId) : null;
            if (paired) this.graph.removeEdge(paired);
            this.graph.removeEdge(edge);
        }
        this.renderer.draw();
        return true;
    }

    /** Ends a node or bend-point drag, however it ended. Safe to call when nothing is being dragged. */
    endDrag() {
        if (!this.draggingNode && !this.draggingControlPoint) return;
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.mapManager.map.dragging.enable();
        // Once per drag, not on every mousemove.
        this.graph.notifyChanged();
    }

    setMode(mode) {
        this.mode = mode;
        // Drop half-finished gestures and highlights so nothing stale carries across modes.
        this.drawingStartNode = null;
        this.draggingNode = null;
        this.draggingControlPoint = null;
        this.renderer.hoveredEdges = null;
        this.mapManager.map.dragging.enable();
        if (mode === 'edit') {
            this.onEnterEdit();
            this.btnEditMode.classList.add('active');
            this.btnSimMode.classList.remove('active');
            this.editTools.classList.remove('hidden');
            this.simTools.classList.add('hidden');
            this.mapManager.map.doubleClickZoom.disable();
        } else {
            this.btnSimMode.classList.add('active');
            this.btnEditMode.classList.remove('active');
            this.simTools.classList.remove('hidden');
            this.editTools.classList.add('hidden');
            this.clearSelection();
            this.mapManager.map.doubleClickZoom.enable();
        }
    }

    setEditSubMode(subMode) {
        this.editSubMode = subMode;
        if (subMode === 'select') {
            this.btnToolSelect.classList.add('active');
            this.btnToolDraw.classList.remove('active');
            this.toolInstruction.innerText = "Select nodes or roads to edit their properties.";
            this.drawingStartNode = null;
        } else {
            this.btnToolDraw.classList.add('active');
            this.btnToolSelect.classList.remove('active');
            this.toolInstruction.innerText = "Click to place nodes. Click two nodes consecutively to connect them.";
            this.clearSelection();
        }
    }

    handleMapClick(lat, lng) {
        if (this.mode !== 'edit') return;
        if (this.draggingNode || this.draggingControlPoint) return;

        if (this.editSubMode === 'draw' && this.isRepeatClick(lat, lng)) return;

        const clickedNode = this.renderer.findNodeAt(lat, lng);

        if (this.editSubMode === 'select') {
            if (clickedNode) {
                this.selectNode(clickedNode);
            } else {
                const clickedEdge = this.renderer.findEdgeAt(lat, lng);
                if (clickedEdge) {
                    this.selectEdge(clickedEdge);
                } else {
                    this.clearSelection();
                }
            }
        } else if (this.editSubMode === 'draw') {
            if (clickedNode) {
                if (this.drawingStartNode && this.drawingStartNode !== clickedNode) {
                    // Create road
                    this.connectNodes(this.drawingStartNode, clickedNode);
                    this.drawingStartNode = clickedNode; 
                } else {
                    this.drawingStartNode = clickedNode;
                }
                // Visual feedback
                this.renderer.setSelection(this.drawingStartNode, null);
            } else {
                // Clicked empty space: Create a new node
                let newNode;
                this.graph.batch(() => {
                    newNode = this.graph.addNode(lat, lng);
                    if (this.drawingStartNode) {
                        this.connectNodes(this.drawingStartNode, newNode);
                    }
                });
                this.drawingStartNode = newNode;
                this.renderer.setSelection(this.drawingStartNode, null);
            }
        }

        // The renderer uses selectedNode for highlighting. 
        if (this.editSubMode === 'select') {
            this.renderer.setSelection(this.selectedNode, this.selectedEdge);
        }
    }

    /**
     * Draws a road from one node to another. If the opposite road already exists on its own, the
     * two are joined into one two-way road (the older road keeps its curve).
     */
    connectNodes(from, to) {
        this.graph.batch(() => {
            const edge = this.graph.addEdge(from, to);
            if (!edge) return;
            const opposite = to.edges.find((e) => e.endNode === from);
            if (opposite && !opposite.pairedEdgeId) this.graph.pairEdges(opposite, edge);
        });
    }

    /**
     * True when this click is the second half of a double-click (within 5 px and 300 ms of the
     * last one), which would otherwise place two nodes on top of each other. Records the click.
     */
    isRepeatClick(lat, lng) {
        const pixel = this.mapManager.latLngToPixel(lat, lng);
        const now = performance.now();
        const last = this.lastClickPixel;
        const repeat = last !== null
            && now - this.lastClickTime < 300
            && Math.hypot(pixel.x - last.x, pixel.y - last.y) <= 5;
        this.lastClickPixel = pixel;
        this.lastClickTime = now;
        return repeat;
    }

    selectNode(node) {
        this.clearFieldErrors();
        this.selectedNode = node;
        this.selectedEdge = null;
        this.updateSelectionUI(`Node selected: ${node.name || node.id}`);
        
        this.inputNodeName.value = node.name;
        // A type the dropdown does not offer would leave it blank, so show "none" instead.
        const knownType = [...this.inputNodeType.options].some((o) => o.value === node.type);
        this.inputNodeType.value = knownType ? node.type : 'none';
        
        this.toggleNodePropertyFields();
        this.inputNodeInflowRate.value = node.inflowRate;

        this.nodeControls.classList.remove('hidden');
        this.edgeControls.classList.add('hidden');
    }

    toggleNodePropertyFields() {
        const type = this.inputNodeType.value;
        if (type === 'inflow_outflow') {
            this.nodeInflowContainer.classList.remove('hidden');
            this.nodePhasesContainer.classList.add('hidden');
        } else if (type === 'traffic_light') {
            this.nodeInflowContainer.classList.add('hidden');
            this.nodePhasesContainer.classList.remove('hidden');
            this.renderPhaseInputs();
        } else {
            this.nodeInflowContainer.classList.add('hidden');
            this.nodePhasesContainer.classList.add('hidden');
        }
    }

    renderPhaseInputs() {
        // The rows below are about to be replaced, so a hovered row can no longer fire mouseleave.
        this.renderer.hoveredEdges = null;
        this.nodePhasesContainer.innerHTML = '';
        if (!this.selectedNode) return;
        
        const incomingEdges = [];
        for (const edge of this.graph.edges.values()) {
            if (edge.endNode === this.selectedNode) {
                incomingEdges.push(edge);
            }
        }
        const phaseObjects = groupEdgesIntoPhases(incomingEdges);
        
        for (let i = 0; i < phaseObjects.length; i++) {
            const phase = phaseObjects[i];
            const div = document.createElement('div');
            div.style.marginBottom = '8px';
            
            const labelText = `Phase ${i+1} (${phase.label}):`;
            
            div.innerHTML = `<label style="display:inline-block; width: 160px; font-size: 0.9em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${phase.label}">${labelText}</label>
                             <input type="number" class="phase-input" data-edge-ids="${phase.edges.map(e => e.id).join(',')}" data-phase="${i + 1}" value="${getPhaseGreenSeconds(this.selectedNode, phase.edges)}" min="${LIMITS.phaseTime.min}" max="${LIMITS.phaseTime.max}" style="width: 50px;">`;
            
            div.addEventListener('mouseenter', () => {
                this.renderer.hoveredEdges = phase.edges;
                this.renderer.draw();
            });
            
            div.addEventListener('mouseleave', () => {
                this.renderer.hoveredEdges = null;
                this.renderer.draw();
            });

            this.nodePhasesContainer.appendChild(div);
        }
        if (phaseObjects.length === 0) {
            this.nodePhasesContainer.innerHTML = '<p style="color:#888; font-size: 0.9em;">Connect incoming roads to configure phases.</p>';
        }
    }

    /** Shows a message under a number field and marks it invalid. */
    showFieldError(input, message) {
        let note = input.nextElementSibling;
        if (!note || !note.classList.contains('field-error')) {
            note = document.createElement('p');
            note.className = 'field-error';
            note.setAttribute('role', 'alert');
            input.insertAdjacentElement('afterend', note);
        }
        note.textContent = message;
        input.setAttribute('aria-invalid', 'true');
    }

    clearFieldError(input) {
        input.removeAttribute('aria-invalid');
        const note = input.nextElementSibling;
        if (note && note.classList.contains('field-error')) note.remove();
    }

    clearFieldErrors() {
        for (const input of document.querySelectorAll('input[aria-invalid]')) this.clearFieldError(input);
    }

    /**
     * Checks a number field. On a bad value the message goes under the field and null comes back,
     * so the caller can stop before changing anything. Otherwise returns the number.
     */
    readField(input, rules) {
        const result = validateNumber(input.value, rules);
        if (result.ok) {
            this.clearFieldError(input);
            return result.value;
        }
        this.showFieldError(input, result.message);
        return null;
    }

    updateSelectedNode() {
        if (this.selectedNode) {
            const node = this.selectedNode;
            const type = this.inputNodeType.value;

            // Check every number first: if any is bad, refuse the whole update and change nothing.
            let inflowRate = node.inflowRate;
            const phaseChanges = [];
            let valid = true;
            if (type === 'inflow_outflow') {
                const v = this.readField(this.inputNodeInflowRate, { label: 'Inflow', ...LIMITS.inflowRate, unit: 'vehicles per minute' });
                if (v === null) valid = false; else inflowRate = v;
            }
            if (type === 'traffic_light') {
                for (const input of this.nodePhasesContainer.querySelectorAll('.phase-input')) {
                    const phaseEdges = input.getAttribute('data-edge-ids').split(',').map((id) => this.graph.edges.get(id)).filter(Boolean);
                    const v = this.readField(input, { label: `Phase ${input.getAttribute('data-phase')} green time`, ...LIMITS.phaseTime, unit: 'seconds' });
                    if (v === null) valid = false; else phaseChanges.push([phaseEdges, v]);
                }
            }
            if (!valid) {
                this.updateSelectionUI('Nothing was changed. Fix the highlighted fields and try again.');
                return;
            }

            node.name = this.inputNodeName.value;
            node.type = type;
            node.inflowRate = inflowRate;
            for (const [phaseEdges, seconds] of phaseChanges) setPhaseGreenSeconds(node, phaseEdges, seconds);
            
            this.updateSelectionUI(`Node updated: ${this.selectedNode.name}`);
            // After the message above, so a reset notice from the engine is not overwritten.
            this.graph.notifyChanged();
            this.renderer.draw();
        }
    }

    selectEdge(edge) {
        this.clearFieldErrors();
        this.selectedEdge = edge;
        this.selectedNode = null;
        this.updateSelectionUI(`Edge selected: ${edge.id}`);
        
        this.inputSpeedLimit.value = edge.speedLimit;
        this.inputEdgeDirection.value = edge.pairedEdgeId ? 'two-way' : 'one-way';
        
        this.edgeControls.classList.remove('hidden');
        this.nodeControls.classList.add('hidden');
    }

    clearSelection() {
        this.selectedNode = null;
        this.selectedEdge = null;
        this.clearFieldErrors();
        this.renderer.hoveredEdges = null;
        this.updateSelectionUI('None');
        this.edgeControls.classList.add('hidden');
        this.nodeControls.classList.add('hidden');
        this.renderer.setSelection(null, null);
    }

    updateSelectionUI(text) {
        this.selectionDetails.innerText = text;
    }

    updateSelectedEdge() {
        if (this.selectedEdge) {
            const newSpeed = this.readField(this.inputSpeedLimit, { label: 'Speed limit', ...LIMITS.speedLimit, unit: 'km/h' });
            if (newSpeed === null) {
                this.updateSelectionUI('Nothing was changed. Fix the highlighted field and try again.');
                return;
            }
            this.selectedEdge.speedLimit = newSpeed;
            
            const edge = this.selectedEdge;
            const dir = this.inputEdgeDirection.value;
            // One user action, so the listeners hear about it once, after the message below.
            this.graph.batch(() => {
                let message = `Edge ${edge.id} updated.`;
                if (dir === 'two-way' && !edge.pairedEdgeId) {
                    // Use the road that already runs the other way, or make one. This road's shape wins.
                    const reverse = this.graph.addEdge(edge.endNode, edge.startNode, newSpeed)
                        ?? edge.endNode.edges.find((e) => e.endNode === edge.startNode);
                    if (!reverse || !this.graph.pairEdges(edge, reverse)) {
                        this.inputEdgeDirection.value = 'one-way';
                        message = `Edge ${edge.id} updated, but it stays one-way because the road coming back could not be joined to it.`;
                    }
                } else if (dir === 'one-way' && edge.pairedEdgeId) {
                    // Remove the reverse road. removeEdge clears this road's pairedEdgeId.
                    const paired = this.graph.edges.get(edge.pairedEdgeId);
                    if (paired) this.graph.removeEdge(paired);
                    edge.pairedEdgeId = null;
                }

                // Sync paired edge speed
                if (edge.pairedEdgeId) {
                    const paired = this.graph.edges.get(edge.pairedEdgeId);
                    if (paired) paired.speedLimit = newSpeed;
                }

                this.updateSelectionUI(message);
                // Make sure a notification goes out even when only the speed changed.
                this.graph.notifyChanged();
            });
            this.renderer.draw();
        }
    }

    exportMap() {
        this.graph.view = this.mapManager.getView();
        const json = this.graph.toJSON();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'traffic_map.json';
        a.click();
        URL.revokeObjectURL(url);
    }

    importMap(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (this.graph.nodes.size > 0 && !confirm('Replace the current map with the imported file?')) {
            this.fileImport.value = '';
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const { warnings } = this.graph.fromJSON(e.target.result);
                this.onGraphReplaced();
                this.clearSelection();
                this.mapManager.showView(this.graph.view, this.graph.getBounds());
                this.renderer.draw();
                if (warnings.length > 0) {
                    const shown = warnings.slice(0, 3).join(' ');
                    const more = warnings.length > 3 ? ` and ${warnings.length - 3} more` : '';
                    const count = warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`;
                    this.updateSelectionUI(`Loaded with ${count}: ${shown}${more}`);
                }
            } catch (err) {
                alert('Failed to load map: ' + err.message);
            } finally {
                // Reset file input so the same file can be chosen again
                this.fileImport.value = '';
            }
        };
        reader.onerror = () => {
            alert('Failed to load map: the file could not be read.');
            this.fileImport.value = '';
        };
        reader.readAsText(file);
    }

    openReadme() {
        this.readmeModal.classList.remove('hidden');
        fetch('./help.md')
            .then(res => res.text())
            .then(text => {
                let html = text
                    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
                    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
                    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
                    .replace(/^\- (.*$)/gim, '<ul><li>$1</li></ul>')
                    .replace(/<\/ul>\r?\n<ul>/gim, '')
                    .replace(/^\d+\. (.*$)/gim, '<ol><li>$1</li></ol>')
                    .replace(/<\/ol>\r?\n<ol>/gim, '')
                    .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
                    .replace(/\*(.*?)\*/gim, '<em>$1</em>')
                    .replace(/`(.*?)`/gim, '<code style="background:#333;padding:2px 4px;border-radius:3px;color:#eee;">$1</code>')
                    .replace(/\[([^\]]+)\]\((https?:\/\/[^\)]+)\)/gim, '<a href="$2" target="_blank" rel="noopener">$1</a>')
                    .replace(/^---/gim, '<hr>')
                    .replace(/\n\n/gim, '<p></p>');
                this.readmeContent.innerHTML = html;
            })
            .catch(err => {
                this.readmeContent.innerHTML = '<p>Error loading help.md</p>';
            });
    }

    closeReadme() {
        this.readmeModal.classList.add('hidden');
    }
}
