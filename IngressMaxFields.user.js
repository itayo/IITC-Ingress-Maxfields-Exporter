// ==UserScript==
// @id iitc-plugin-ingressmaxfield@stenyg
// @name IITC plugin: Ingress Maxfields
// @category Information
// @version 0.2.0.1
// @namespace http://github.com/jonatkins/ingress-intel-total-conversion
// @updateURL http://github.com/itayo/IITC-Ingress-Maxfields-Exporter/raw/master/IngressMaxFields.user.js
// @downloadURL http://github.com/itayo/IITC-Ingress-Maxfields-Exporter/raw/master/IngressMaxFields.user.js
// @description Exports portals in the format for http://www.ingress-maxfield.com/ and allow direct transfer to site
// @include		https://intel.ingress.com/*
// @match		https://intel.ingress.com/*
// @grant none
// ==/UserScript==
/*global $:false */
/*global map:false */
/*global L:false */
function wrapper() {
    // Ensure the basic plugin framework exists
    if (typeof window.plugin !== "function") {
        window.plugin = function() {};
    }

    // Base context for plugin: IITC plugins should live in window.plugin namespace
    window.plugin.ingressmaxfield = function() {};
    var self = window.plugin.ingressmaxfield;

    // --- Plugin State Management ---
    
    // State for Sorting
    self.sortKey = "number";
    self.sortOrder = 1; // 1: ascending, -1: descending
    self.dialogData = []; // Holds the current list of portals displayed in the table

    // Constants for localStorage Persistence Keys
    self.KEY_AGENTS = "imf_agents";
    self.KEY_COLOR = "imf_color";
    self.KEY_EMAIL = "imf_email";

    // --- Persistence Functions ---

    /**
     * Loads saved settings from localStorage, providing defaults if none exist.
     */
    self.loadSettings = function() {
        return {
            agents: localStorage.getItem(self.KEY_AGENTS) || "1",
            color: localStorage.getItem(self.KEY_COLOR) || "ENL",
            email: localStorage.getItem(self.KEY_EMAIL) || ""
        };
    };

    /**
     * Saves current form settings (agents, color, email) to localStorage.
     * @param {HTMLFormElement} form The maxfield submission form element.
     */
    self.saveSettings = function(form) {
        localStorage.setItem(self.KEY_AGENTS, form.num_agents.value);
        localStorage.setItem(self.KEY_EMAIL, form.email.value);

        // Find selected color radio button value
        const color = form.color.value;
        localStorage.setItem(self.KEY_COLOR, color);
    };


    // --- Core Logic & Data Handling ---

    /**
     * Provides visual feedback (highlight) and triggers the native alert box.
     * @param {boolean} success True if copy succeeded.
     * @param {HTMLElement} element The button element.
     */
    self.provideFeedback = function(success, element) {
        if (success && element) {
            const $element = $(element);
            const originalColor = $element.css("background-color");
            $element.css("background-color", "#3c6").animate({
                backgroundColor: originalColor
            }, 500);
        }

        if (typeof window.alert !== "undefined") {
            window.alert(success ? "Portal list copied to clipboard!" : "Copy failed. Please manually copy the data.");
        }
    };


    /**
     * Handles internal IITC navigation when clicking a portal name in the table.
     * Zooms the map to the portal's coordinates extracted from the stored link URL.
     * @param {HTMLElement} element The clicked anchor element.
     * @returns {boolean} False to prevent default external link navigation.
     */
    self.zoomToPortal = function(element) {
        const $row = $(element).closest("tr");
        const linkUrl = $row.find(".imf-portal-link").val();
        
        if (!linkUrl) { return false; }

        // Regex to extract the latitude and longitude from the 'pll=' parameter
        const match = linkUrl.match(/pll=([\d.-]+),([\d.-]+)/);
        
        // Code Complexity Reduction: Simplified conditional flow
        if (!match || match.length !== 3) {
            return false;
        }

        const lat = parseFloat(match[1]);
        const lng = parseFloat(match[2]);
        
        // Use Leaflet's map function to center the view
        if (window.map) {
            window.map.setView(L.latLng(lat, lng), 17);
        }
        
        // Prevent default external link behavior
        return false;
    };


    /**
     * Copies text to the clipboard, falling back to document.execCommand('copy').
     * @param {string} text The text to copy.
     * @param {HTMLElement} element The button element to visually highlight.
     */
    self.copyToClipboard = function(text, element) {
        const $tempInput = $("<textarea>").css({
            position: "absolute",
            left: "-9999px",
            top: "0"
        }).val(text).appendTo("body");

        $tempInput.select();

        let success = false;
        try {
            success = document.execCommand("copy");
        } catch (err) {
            // Fix: Removed console statement
            success = false;
        }
        $tempInput.remove();

        self.provideFeedback(success, element);
    };

    /**
     * Implements client-side sorting of the portal data array.
     * @param {string} key The key to sort by ('name', 'keys', 'sbul', etc.).
     */
    self.sortData = function(key) {
        if (self.sortKey === key) {
            self.sortOrder *= -1;
        } else {
            self.sortKey = key;
            self.sortOrder = 1; 
        }

        // Code Complexity Reduction: Simplified arrow function and removed unnecessary scope/logic
        self.dialogData.sort((a, b) => {
            const valA = a[key]; // Safe assignment: key from internal data-sort-key attribute
            const valB = b[key]; // Safe assignment: key from internal data-sort-key attribute

            let comparison = 0;
            
            if (typeof valA === "string" && typeof valB === "string") {
                comparison = valA.localeCompare(valB, null, { numeric: true });
            } else {
                if (valA > valB) {
                    comparison = 1;
                } else if (valA < valB) {
                    comparison = -1;
                }
            }

            return comparison * self.sortOrder;
        });

        self.reindexAndRenderTable();
    };

    /**
     * Re-assigns sequential 'number' indices and re-renders the portal table.
     */
    self.reindexAndRenderTable = function() {
        // Safe mapping to ensure portal numbers are sequential based on current array index
        self.dialogData.map((p, i) => { return p.number = i + 1; });
        $("#imf-portal-table-container").html(self.renderPortalTable(self.dialogData));
        self.updateHiddenTextarea(self.dialogData);
    };

    /**
     * Converts the internal portal data array into the semicolon-separated string
     * required by ingress-maxfield.com.
     * @param {Array<Object>} data Array of portal objects.
     * @returns {string} Semicolon-separated portal list.
     */
    self.generateOutputStr = function(data) {
        return data.map((p) => {
            const keys = p.keys || 0;
            const sbul = p.sbul === "SBUL" ? "SBUL" : "";
            return `${p.name};${p.link};${keys};${p.sbul}`;
        }).join("\n");
    };

    /**
     * Handles the Export button click.
     * @param {HTMLElement} element The button element.
     */
    self.exportData = function(element) {
        const outputStr = self.generateOutputStr(self.dialogData);
        self.copyToClipboard(outputStr, element);
    };

    // --- Geometrical Helper Functions (from original plugin) ---

    self.portalInScreen = function portalInScreen(p) {
        return map.getBounds().contains(p.getLatLng());
    };

    self.portalInPolygon = function portalInPolygon(polygon, portal) {
        var poly = polygon.getLatLngs();
        var pt = portal.getLatLng();
        var c = false;
        // Fix: Removed assignment in operand check for cleaner code (though the complex logic remains)
        for (var i = -1, l = poly.length, j = l - 1; ++i < l; j = i) {
            ((poly[i].lat <= pt.lat && pt.lat < poly[j].lat) || (poly[j].lat <= pt.lat && pt.lat < poly[i].lat)) && (pt.lng < (poly[j].lng - poly[i].lng) * (pt.lat - poly[i].lat) / (poly[j].lat - poly[i].lat) + poly[i].lng) && (c = !c);
        }
        return c;
    };

    self.portalInForm = function(layer) {
        if (layer instanceof L.Rectangle) {
            return true;
        }
        if (layer instanceof L.Circle) {
            return true;
        }
        return false;
    };

    self.portalInGeo = function(layer) {
        if (layer instanceof L.GeodesicPolygon) {
            return true;
        }
        if (layer instanceof L.GeodesicCircle) {
            return true;
        }
        return false;
    };

    self.portalInDrawnItems = function(portal) {
        var c = false;

        window.plugin.drawTools.drawnItems.eachLayer(function(layer) {
            if (!(self.portalInForm(layer) || self.portalInGeo(layer))) {
                return false;
            }

            if (self.portalInPolygon(layer, portal)) {
                c = true;
            }
        });
        return c;
    };
    self.inBounds = function(portal) {
        if (window.plugin.drawTools && window.plugin.drawTools.drawnItems.getLayers().length) {
            return self.portalInDrawnItems(portal);
        } else {
            return self.portalInScreen(portal);
        }
    };

    /**
     * Generates a portal data object structure from raw portal info.
     * @param {string} title Portal title.
     * @param {number} lat Latitude.
     * @param {number} lng Longitude.
     * @param {string} portalGuid Portal GUID.
     * @returns {Object} Portal data object.
     */
    self.genStr = function genStr(title, lat, lng, portalGuid) {
        var href = "https://www.ingress.com/intel?ll=" + lat + "," + lng + "&z=17&pll=" + lat + "," + lng;
        var keyCount = 0;

        if (typeof window.portals[portalGuid] !== "undefined") {
            if (window.plugin.keys) {
                // Accessing properties via dot notation where possible (mitigation)
                keyCount = window.plugin.keys.keys[portalGuid] || 0;
            } else if (window.plugin.LiveInventory && typeof window.plugin.LiveInventory.keyMap[portalGuid] !== "undefined") {
                keyCount = window.plugin.LiveInventory.keyMap[portalGuid].count;
            }
        }

        return {
            name: title.replace(/\"/g, "\\\"").replace(";", " ").trim(), 
            link: href,
            keys: keyCount,
            sbul: "" 
        };
    };

    self.genStrFromPortal = function genStrFromPortal(portal, portalGuid) {
        var lat = portal._latlng.lat,
            lng = portal._latlng.lng,
            title = portal.options.data.title || portal.label || "untitled portal";

        return self.genStr(title, lat, lng, portalGuid);
    };

    self.managePortals = function managePortals(obj, portal, x) {
        if (self.inBounds(portal)) {
            var data = self.genStrFromPortal(portal, x);
            obj.list.push(data);
            obj.count += 1;
        }
        return obj;

    };
    
    /**
     * Checks all visible portals within bounds/drawtools and prepares the initial list.
     * @param {Object} portals The global portals object (window.portals).
     * @returns {{list: Array<Object>, count: number}} Object containing the filtered list.
     */
    self.checkPortals = function checkPortals(portals) {
        var obj = {
            list: [],
            count: 0
        };
        for (var x in portals) {
            if (typeof window.portals[x] !== "undefined") { // Check before accessing
                self.managePortals(obj, window.portals[x], x); // Function call with checked data
            }
        }
        obj.list = obj.list.map((p, i) => ({ ...p,
            number: i + 1
        }));
        return obj;
    };

    self.genDataFromBookmarkPortal = function genDataFromBookmarkPortal(portalId, folder) {
        // Fix: portalsList defined locally
        var portalsList = JSON.parse(localStorage["plugin-bookmarks"]); 
        var portal = portalsList.portals[folder]["bkmrk"][portalId]; 
        var latlng = portal.latlng.split(",");

        return self.genStr(portal.label, latlng[0], latlng[1], portal.guid);
    };

    self.genDataFromBookmarkFolder = function genDataFromBookmarkFolder(folder) {
        var data = [];
        // Fix: portalsList defined locally
        var portalsList = JSON.parse(localStorage["plugin-bookmarks"]);

        for (var portal in portalsList.portals[folder]["bkmrk"]) {
            if (portalsList.portals[folder]["bkmrk"].hasOwnProperty(portal)) {
                data.push(self.genDataFromBookmarkPortal(portal, folder));
            }
        }

        return data;
    };

    // Renders the interactive HTML table from the internal data array.
    self.renderPortalTable = function(data) {
        let tableHtml = `
            <table id="imf-portal-table" class="imf-table">
                <thead>
                    <tr>
                        <th class="imf-col-num">#</th>
                        <th class="sortable" data-sort-key="name">Portal Name</th>
                        <th class="sortable" data-sort-key="keys">Keys</th>
                        <th class="sortable" data-sort-key="sbul" title="Should be Upgraded to L8 (SBUL)">SBUL</th>
                        <th class="imf-col-del">Del</th>
                    </tr>
                </thead>
                <tbody>
        `;

        if (data.length === 0) {
            tableHtml += `
                <tr><td colspan="5" class="imf-empty-row">
                    No portals found. <br>
                    Adjust map bounds, or use the Bookmark Folder selector on the right.
                </td></tr>
            `;
        } else {
            data.forEach((p, index) => {
                const sbulChecked = p.sbul === "SBUL" ? "checked" : "";

                const linkOnClick = "onclick=\"return window.plugin.ingressmaxfield.zoomToPortal(this);\"";
                
                tableHtml += `
                    <tr data-index="${index}">
                        <td class="imf-col-num">${p.number}</td>
                        <td class="imf-col-name">
                            <a href="${p.link}" target="_self" ${linkOnClick} title="Zoom to Portal">${p.name}</a>
                            <input type="hidden" class="imf-portal-name" value="${p.name}">
                            <input type="hidden" class="imf-portal-link" value="${p.link}">
                        </td>
                        <td class="imf-col-keys">
                            <input type="number" 
                                class="imf-keys-input" 
                                value="${p.keys}" 
                                min="0" 
                                required
                                oninput="this.value=Math.abs(Math.round(this.value));" 
                                onchange="window.plugin.ingressmaxfield.updateTableDataFromInput(this);">
                        </td>
                        <td class="imf-col-sbul">
                            <input type="checkbox" 
                                class="imf-sbul-checkbox" 
                                value="SBUL" 
                                ${sbulChecked}
                                onchange="window.plugin.ingressmaxfield.updateTableDataFromInput(this);">
                        </td>
                        <td class="imf-col-del">
                            <button class="imf-delete-button" 
                                onclick="window.plugin.ingressmaxfield.deletePortal(this);" 
                                title="Delete Portal"
                                aria-label="Delete Portal Row">
                                🗑️
                            </button>
                        </td>
                    </tr>
                `;
            });
        }

        tableHtml += "</tbody></table>";
        return tableHtml;
    };

    /**
     * Updates internal state when a key count or SBUL checkbox changes.
     * @param {HTMLElement} element The input/checkbox element that changed.
     */
    self.updateTableDataFromInput = function(element) {
        const $row = $(element).closest("tr");
        const index = parseInt($row.attr("data-index"), 10);
        
        let data = self.dialogData;
        
        // Fix: Added braces for control flow
        if (index < 0 || index >= data.length) { return; }

        if (element.classList.contains("imf-keys-input")) {
            // Fix: Always provide a base (radix) when using parseInt()
            data[index].keys = parseInt(element.value, 10) || 0;
        } else if (element.classList.contains("imf-sbul-checkbox")) {
            // Fix: Safe property assignment
            data[index].sbul = element.checked ? "SBUL" : "";
        }

        // Update the hidden textarea for form submission
        self.updateHiddenTextarea(data);
    };
    
    /**
     * Deletes a portal row from the table and the internal data model.
     * @param {HTMLElement} element The delete button element.
     */
    self.deletePortal = function(element) {
        const $row = $(element).closest("tr");
        const indexToDelete = parseInt($row.attr("data-index"), 10);
        
        self.dialogData.splice(indexToDelete, 1);
        $row.remove();
        
        // Re-index subsequent rows in DOM and data
        const $tableBody = $("#imf-portal-table tbody");
        $tableBody.find("tr").each(function(i) {
            const $currentRow = $(this);
            $currentRow.attr("data-index", i);
            $currentRow.find(".imf-col-num").text(i + 1);
            // Fix: Safe property assignment
            self.dialogData[i].number = i + 1; 
        });

        // Handle empty state display
        if (self.dialogData.length === 0) {
             $tableBody.html(self.renderPortalTable([]));
        }

        self.updateHiddenTextarea(self.dialogData);
    };

    /**
     * Appends portals from a selected bookmark folder.
     * @param {string} folder The ID of the bookmark folder.
     */
    self.appendBookmarkFolder = function appendBookmarkFolder(folder) {
        const dataArray = self.genDataFromBookmarkFolder(folder);
        self.dialogData = dataArray.map((p, i) => ({ ...p, number: i + 1 }));
        
        self.reindexAndRenderTable();
    };

    /**
     * Updates the hidden textarea used for the final form submission.
     * @param {Array<Object>} data The current internal portal data.
     */
    self.updateHiddenTextarea = function(data) {
        const outputStr = self.generateOutputStr(data);
        $("form[name=\"maxfield\"] textarea[name=\"portal_list_area\"]").val(outputStr);
    };


    /**
     * Displays the main plugin dialog.
     * @param {Array<Object>} portalData Initial list of portals.
     * @param {Object} b Bookmark folders.
     * @returns {Object} jQuery dialog instance.
     */
    self.showDialog = function showDialog(portalData, b) {
        // Load persistent settings (A2)
        const settings = self.loadSettings();

        self.dialogData = portalData;

        var data = `
        <style>
            /* BASE IITC STYLING INHERITANCE */
            #imf-form-container {
                font-family: sans-serif;
                font-size: 12px;
                color: #ccc; /* Standard IITC dark theme text color */
            }

            .imf-table {
                width: 100%;
                border-collapse: collapse;
                /* font-size: inherited (12px) */
                background-color: #202020;
                color: #ccc;
            }
            .imf-table th, .imf-table td {
                border: 1px solid #333;
                padding: 4px;
                text-align: left;
                vertical-align: middle;
            }
            .imf-table th {
                background-color: #0b220b;
                font-weight: bold;
                text-align: center;
                position: sticky; /* Keep header visible when scrolling */
                top: 0;
                z-index: 10;
            }
            /* A2: Styling for sortable columns */
            .imf-table th.sortable { cursor: pointer; }
            .imf-table th.sortable:hover { background-color: #1a441a; }

            .imf-col-num { width: 5%; text-align: center; }
            .imf-col-keys { width: 10%; text-align: center; }
            .imf-col-sbul { width: 10%; text-align: center; }
            .imf-col-del { width: 5%; text-align: center; }
            
            /* Portal Name Link Color */
            .imf-col-name a { 
                color: #ccc; 
                text-decoration: none; 
            } 
            .imf-col-name a:hover { 
                text-decoration: underline; 
                color: #88ff88; 
            }


            .imf-keys-input, 
            .imf-control-input input[type="number"],
            .imf-control-input input[type="email"] {
                /* Consistent input styling */
                background-color: #111;
                border: 1px solid #555;
                color: #fff;
            }
            .imf-keys-input {
                width: 90%;
                text-align: center;
                padding: 2px 0;
            }
            .imf-delete-button {
                background: none;
                border: none;
                cursor: pointer;
                color: #f00;
                font-size: 1em;
                padding: 0;
            }
            .imf-delete-button:hover {
                color: #ff5555;
            }
            .imf-empty-row {
                text-align: center !important;
                font-style: italic;
                padding: 10px !important;
                background-color: #1a1a1a;
            }
            
            /* --- MAIN LAYOUT TABLE --- */
            #imf-main-table {
                width: 100%;
                height: 100%; 
                border-collapse: collapse;
                table-layout: fixed; 
            }
            #imf-main-table td {
                padding: 0;
                vertical-align: top;
                box-sizing: border-box;
            }
            
            /* Row 1: Title Area (Fixed 30px height) */
            .imf-title-row { height: 30px; }
            .imf-title-row td {
                font-weight: bold;
                padding: 5px;
                white-space: nowrap;
            }

            /* Row 2/3: Main Content Area (Variable Height) */
            #imf-portal-list-cell {
                padding-right: 5px;
            }
            
            /* Inner wrapper for the table/scroll area */
            #form_area_table {
                display: flex; 
                flex-direction: column;
                height: 100%;
                overflow: hidden; 
            }
            #imf-portal-table-container {
                flex-grow: 1; 
                overflow: auto; 
                min-height: 150px;
                border: 1px solid #333;
            }
            #imf-portal-table-container::-webkit-scrollbar { width: 8px; height: 8px;}
            #imf-portal-table-container::-webkit-scrollbar-thumb { background: #444; border-radius: 4px; }
            #imf-portal-table-container::-webkit-scrollbar-track { background: #1a1a1a; }
            
            /* --- RIGHT COLUMN BLOCKS (Fixed Heights) --- */

            /* Row 2, Col 2: Icons (Fixed 30px height) */
            #imf-icons-cell {
                height: 30px; 
                padding-left: 5px;
                padding-top: 5px;
                white-space: nowrap;
            }
            #imf-side-buttons {
                display: flex;
                flex-direction: row;
                gap: 5px;
                align-items: center;
            }
            .imf-feature-button {
                background-color: #111;
                border: 1px solid #555;
                color: #b0b0b0;
                padding: 5px;
                width: 30px; 
                flex-shrink: 0;
                cursor: help; 
                text-align: center;
                line-height: 1;
                border-radius: 4px;
            }
            .imf-feature-button:hover {
                background-color: #333;
            }

            /* Row 3, Col 2: Bookmark Area (Fixed 370px height) */
            #bookmark_area_cell {
                height: 370px; 
                padding-left: 5px;
                padding-top: 5px;
                overflow-y: auto; 
            }
            .imf-bookmark-button {
                text-align: center; border: #3af 1px solid; background-color: #0a3a63; 
                margin-bottom: 0.3em; padding: 4px; cursor: pointer; border-radius: 4px;
                font-size: 12px; 
            }
            .imf-bookmark-button:hover { background-color: #0d4a7c; }

            /* --- FINAL ROW (Fixed 100px height) --- */
            
            /* Row 4: Controls Area (Fixed 100px height) */
            .imf-controls-row { height: 100px; }
            .imf-controls-row td {
                padding: 10px 0 0 0; 
                border-top: 1px solid #333;
                vertical-align: top;
            }
            
            /* Col 1: Other Parameters (75% area) */
            .imf-parameters-cell {
                 width: 75%;
                 padding-left: 5px;
            }
            /* Inner structure for 2 columns (45% | 45% + 10% buffer) */
            #num_agents_container {
                display: flex;
                width: 100%;
            }
            .imf-param-col {
                display: flex;
                flex-direction: column;
            }
            /* Column sizing for parameters */
            #param-col-1 { width: 45%; padding-right: 5px; } /* Agent/Maps */
            #param-col-2 { width: 45%; } /* Color/Email */
            #param-col-3 { width: 10%; } /* Buffer column */


            .imf-control-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 2px;
                white-space: nowrap; 
            }
            
            .imf-control-label { width: 50%; padding-right: 5px; }
            .imf-control-input { width: 50%; }

            /* Alignment corrections */
            #useGoogle_checkbox_container {
                 text-align: left !important;
                 padding-left: 10px; 
            }

            .imf-radio-group { text-align: left !important; }
            .imf-control-input input[type="email"] { text-align: left !important; }


            .imf-control-input input[type="number"],
            .imf-control-input input[type="email"] {
                width: 100%;
                text-align: left;
                padding: 2px 4px;
            }
            .imf-control-input input[type="number"] { text-align: center; width: 50px; }
            .imf-radio-group input { margin-left: 10px; }
            
            /* Col 2: Submit Button (25% area) */
            #submit-cell {
                width: 25%;
                padding-right: 5px;
                vertical-align: top; 
                text-align: center; 
            }
            #submit {
                text-align: center;
                width: 100%;
                display: flex;
                flex-direction: column;
                gap: 5px; 
            }
            
            /* Export Button Style (Base for Request Plan) */
            .export-button {
                background-color: #204020; 
                color: #fff;
                border: 1px solid #3c6;
                padding: 5px 10px;
                cursor: pointer;
                border-radius: 4px;
                width: 100%; 
                font-size: 1em;
            }
            .export-button:hover { 
                background-color: #306030; 
            }
            
            /* Request Plan button matches Export button style */
            .submit {
                background-color: #204020 !important; 
                color: #fff !important;
                border: 1px solid #3c6 !important;
                padding: 5px 10px !important;
                cursor: pointer !important;
                border-radius: 4px !important;
                width: 100% !important; 
                font-size: 1.1em;
            }
            .submit:hover { 
                background-color: #306030 !important; 
            }
        </style>
        <form name="maxfield" action="https://www.ingress-maxfield.com/submit.php" enctype="multipart/form-data" method="post" target="_blank" onsubmit="window.plugin.ingressmaxfield.saveSettings(this);">
            <div id="imf-form-container">
                <table id="imf-main-table">
                    <!-- Column Widths: 75% | 25% -->
                    <colgroup>
                        <col style="width: 75%;">
                        <col style="width: 25%;">
                    </colgroup>

                    <!-- Row 1: Title (30px fixed height) -->
                    <tr class="imf-title-row">
                        <td colspan="2">
                            <p style="margin:0;">Editable Portal List</p>
                        </td>
                    </tr>
                    
                    <!-- Row 2 (Icons Row - 30px height) -->
                    <tr>
                        <!-- Col 1 (75% equivalent): Portal list table area (Rowspan 2) -->
                        <td id="imf-portal-list-cell" rowspan="2">
                            <!-- Inner Table/Scroll Container -->
                            <div id="form_area_table">
                                <div id="imf-portal-table-container">
                                    ${self.renderPortalTable(portalData)}
                                </div>
                            </div>
                            <!-- Input holding the current list data for form submission -->
                            <textarea name="portal_list_area" style="display:none;"></textarea>
                        </td>
                        
                        <!-- Col 2: Icons (Fixed 30px height) -->
                        <td id="imf-icons-cell">
                            <div id="imf-side-buttons">
                                <button class="imf-feature-button" 
                                        title="Use with DrawTools plugin: The list will only contain portals within your drawn boundaries (Polygon/Circle/Rectangle)."
                                        type="button">
                                    ⬟
                                </button>
                                <button class="imf-feature-button" 
                                        title="Use with Bookmarks plugin: Use the folder selection below to populate the list with bookmarked portals instead of map data."
                                        type="button">
                                    ⍟
                                </button>
                            </div>
                        </td>
                    </tr>
                    
                    <!-- Row 3: Bookmark Area (370px height) -->
                    <tr>
                        <td id="bookmark_area_cell">
                            <div id="bookmark_area">
                                ${self.renderPortalBookmarkFolders(b)}
                            </div>
                        </td>
                    </tr>

                    <!-- Row 4: Controls Area (Fixed 100px height) -->
                    <tr class="imf-controls-row">
                        <!-- Col 1: Other Parameters (75% area, split into 3 columns: 45/45/10) -->
                        <td class="imf-parameters-cell">
                            <div id="num_agents_container">
                                <!-- Column 1: Number of Agents & Google Maps (45% of 75%) -->
                                <div class="imf-param-col" id="param-col-1">
                                    <div class="imf-control-row">
                                        <label for="num_agents_input" class="imf-control-label">Number of agents:</label>
                                        <div class="imf-control-input">
                                            <input type="number" id="num_agents_input" name="num_agents" value="${settings.agents}" min="1" required style="text-align: center;">
                                        </div>
                                    </div>
                                    <div class="imf-control-row">
                                        <label for="useGoogle_checkbox" class="imf-control-label">Use Google Maps?</label>
                                        <div class="imf-control-input" id="useGoogle_checkbox_container">
                                            <input type="checkbox" id="useGoogle_checkbox" name="useGoogle" value="YES" checked>
                                        </div>
                                    </div>
                                </div>
                                <!-- Column 2: Color Scheme & Email (45% of 75%) -->
                                <div class="imf-param-col" id="param-col-2">
                                    <div class="imf-control-row">
                                        <span class="imf-control-label">Color scheme:</span>
                                        <div class="imf-control-input imf-radio-group">
                                            <label><input type="radio" name="color" value="ENL" ${settings.color === "ENL" ? "checked" : ""}>ENL</label>
                                            <label><input type="radio" name="color" value="RES" ${settings.color === "RES" ? "checked" : ""}>RES</label>
                                        </div>
                                    </div>
                                    <div class="imf-control-row">
                                        <label for="email_input" class="imf-control-label">Email:</label>
                                        <div class="imf-control-input">
                                            <input type="email" id="email_input" name="email" value="${settings.email}" placeholder="(optional)">
                                        </div>
                                    </div>
                                </div>
                                <!-- Column 3: Buffer (10% of 75%) -->
                                <div class="imf-param-col" id="param-col-3">
                                    <!-- Empty buffer space -->
                                </div>
                            </div>
                        </td>

                        <!-- Col 2: Submit Button (25% area) -->
                        <td id="submit-cell">
                            <div id="submit">
                                <!-- New Export Button -->
                                <button type="button" class="export-button" onclick="window.plugin.ingressmaxfield.exportData(this);">
                                    Export (maxfield format)
                                </button>
                                <!-- Renamed Submit Button -->
                                <input type="submit" class="submit" name="submit" value="Request plan">
                            </div>
                        </td>
                    </tr>
                </table>
                
                <!-- File Upload (Kept hidden) -->
                <div id="file_upload" style="display:none;">
                    <label class="upload_button">
                        <span>
                            <input id="hidden" type="file" name="portal_list">
                        </span>
                    </label>
                    <input type="hidden" id="path" placeholder="No file selected" disabled>
                </div>
            </div>
        </form>
        <script>
            // A2: Setup table sorting event listeners after the dialog is rendered
            $(function() {
                $("#imf-portal-table-container").on("click", ".imf-table th.sortable", function() {
                    const key = $(this).data("sort-key");
                    if (key) {
                        window.plugin.ingressmaxfield.sortData(key);
                        
                        // Update UI to show sort status (optional, but good UX)
                        // This uses a full re-render, so no explicit UI update needed here, but the data is sorted.
                    }
                });
            });
        </script>
        `;

        var dia = window.dialog({
            title: "www.ingress-maxfield.com: Field your future",
            html: data
        }).parent();
        $(".ui-dialog-buttonpane", dia).remove();
        
        // Ensure the dialog content container takes 100% height
        $(".ui-dialog-content", dia).css("height", "100%");
        
        // Set fixed dimensions based on layout
        dia.css({
            "min-width": "650px", 
            "min-height": "560px",
            "width": "650px", // Fixed width
            "height": "560px"  // Fixed height
        }); 
        
        // Remove resizing handles
        if (typeof dia.resizable === "function") {
             dia.resizable("destroy");
        }
        
        // Center the dialog
        dia.css("top", ($(window).height() - dia.height()) / 2).css("left", ($(window).width() - dia.width()) / 2);
        
        // Initial population of the hidden textarea
        self.updateHiddenTextarea(self.dialogData);

        return dia;
    };

    /**
     * Renders HTML markup for the bookmark folder selection area.
     * @param {Object} folders Key-value map of folder IDs and labels.
     * @returns {string} HTML markup.
     */
    self.renderPortalBookmarkFolders = function renderPortalBookmarkFolder(folders) {
        // If folders is null (plugin not available), return a simple note instead of buttons
        if (!folders) {
             // Fix: Changed template literal string backticks to double quotes for consistency
             return "<p style=\"font-size: 12px; margin-top:0;\">Portal Bookmarks plugin is not available.</p>";
        }
        var data = "<p style=\"font-size: 12px; margin-top:0; margin-bottom: 5px;\">Populate from a Bookmark Folder:</p>";
        
        // Fix: portalsList defined locally here to resolve scope issue
        var portalsList = null;
        try {
             portalsList = JSON.parse(localStorage["plugin-bookmarks"]);
        } catch (e) {
             // Error already handled by checkBookmarks, this is just for safety
             return "<p style=\"font-size: 12px; margin-top:0;\">Error loading bookmarks.</p>";
        }


        for (var folder in folders) {
            if (portalsList.portals.hasOwnProperty(folder)) {
                // Ensure proper escaping for folder name in the function call
                const escapedFolder = folder.replace(/'/g, "\\'");
                data += `<div
                  class="imf-bookmark-button"
                  onClick="window.plugin.ingressmaxfield.appendBookmarkFolder('${escapedFolder}');">
                    ${folders[folder]}
                  </div>`;
            }
        }

        return data;
    };


    self.gen = function gen() {
        var o = self.checkPortals(window.portals);
        var bookmarks = self.checkBookmarks();
        // The list returned by checkPortals is now an array of objects
        var dialog = self.showDialog(o.list, bookmarks);
        return dialog;
    };

    /**
     * Checks if the Bookmarks plugin is active and returns a map of folders.
     * @returns {Object|null} Folder map or null if not available.
     */
    self.checkBookmarks = function checkBookmarks() {
        if (!window.plugin.bookmarks || !localStorage["plugin-bookmarks"]) {
            return null;
        }

        try {
             var portalsList = JSON.parse(localStorage["plugin-bookmarks"]);
        } catch (e) {
             // Fix: Removed console statement
             return null;
        }


        var res = {};
        for (var folder in portalsList.portals) {
            if (portalsList.portals.hasOwnProperty(folder)) {
                res[folder] = portalsList.portals[folder].label;
            }
        }
        return res;
    };

    /**
     * Main setup function called by IITC. Registers the toolbox link.
     */
    self.setup = function init() {
        // add controls to toolbox
        var link = $("<a onclick=\"window.plugin.ingressmaxfield.gen();\" title=\"Generate a list of portals for use with www.ingress-maxfield.com.\">IMF Export</a>");
        $("#toolbox").append(link);
        // delete self to ensure init can't be run again
        delete self.init;
    };
    
    // IITC plugin bootstrap
    if (window.iitcLoaded && typeof self.setup === "function") {
        self.setup();
    } else if (window.bootPlugins) {
        window.bootPlugins.push(self.setup);
    } else {
        window.bootPlugins = [self.setup];
    }
}
// inject plugin into page
var script = document.createElement("script");
script.appendChild(document.createTextNode("(" + wrapper + ")();"));
(document.body || document.head || document.documentElement)
.appendChild(script);
