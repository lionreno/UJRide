// Client-side logic for ujride-core.js — handles UI state, routing algorithms, and localStorage sync
/**
 * UJRide Core Algorithms & Unified Data Layer
 * 1. Spatial-Temporal Clustering (K-Means / DBSCAN-inspired District + Time Window Grouping)
 * 2. Dijkstra's Shortest Path Algorithm (Jeddah Districts -> University of Jeddah - Al-Faisaliah)
 * 3. CVRPTW (Capacitated Vehicle Routing Problem with Time Windows)
 * 4. Haversine Distance & Dynamic ETA Estimation
 */

/**
 * UJRideCore Module (Revealing Module Pattern)
 * Centralizes all state management (localStorage persistence), data normalization,
 * and intelligent transportation algorithms (Dijkstra, Spatial-Temporal Clustering, CVRPTW, Haversine ETA).
 */
const UJRideCore = (() => {
    // Centralized localStorage schema keys ensuring consistent cross-page synchronization
    // across Student, Driver, and Supervisor portals.
    const KEYS = {
        STUDENTS: 'ujride_registered_students',
        DRIVERS: 'ujride_registered_drivers',
        SUPERVISORS: 'ujride_registered_supervisors',
        CURRENT_STUDENT: 'currentStudent',
        CURRENT_USER: 'currentUser',
        CURRENT_DRIVER: 'currentDriver',
        CURRENT_SUPERVISOR: 'currentSupervisor',
        BOOKINGS: 'ujride_bookings',
        LEGACY_BOOKINGS: 'bookings',
        ACTIVE_BOOKING: 'activeBooking',
        LIVE_FLEET: 'ujride_live_fleet_positions',
        BOARDING_STATUS: 'ujride_boarding_statuses',
        DRIVER_ALERTS: 'ujride_driver_alerts',
        LOGINS: 'ujride_login_records'
    };

    // Destination hub coordinates representing University of Jeddah - Al-Faisaliah Campus.
    const UNIVERSITY_NODE = {
        id: 'UJ_FAISALIAH',
        name: 'جامعة جدة - فرع الفيصلية',
        coords: [21.5390, 39.1680]
    };

    // Default centroid GPS coordinates [lat, lng] for supported Jeddah residential districts.
    const DISTRICT_COORDS = {
        'حي الصفا - جدة': [21.5735, 39.1985],
        'حي المروة - جدة': [21.5920, 39.1950]
    };

    // Coordinate lookup table for every intermediate intersection/arterial road node in the routing graph.
    const NODE_COORDS = {
        'حي المروة - جدة': [21.5920, 39.1950],
        'حي الصفا - جدة': [21.5735, 39.1985],
        'تقاطع الأمير ماجد': [21.5780, 39.1865],
        'شارع أم القرى': [21.5645, 39.1895],
        'حي السلامة': [21.5690, 39.1650],
        'حي النزهة': [21.5585, 39.1815],
        'جامعة جدة - فرع الفيصلية': [21.5390, 39.1680]
    };

    // Weighted directed road graph mapping Jeddah intersections and main arteries;
    // edge weights represent approximate travel distance in kilometers for Dijkstra's algorithm.
    const ROAD_GRAPH = {
        'حي المروة - جدة': {
            'تقاطع الأمير ماجد': 5,
            'حي السلامة': 7,
            'حي النزهة': 8
        },
        'حي الصفا - جدة': {
            'شارع أم القرى': 5,
            'حي السلامة': 6,
            'حي النزهة': 7
        },
        'تقاطع الأمير ماجد': {
            'حي المروة - جدة': 5,
            'حي النزهة': 6,
            'جامعة جدة - فرع الفيصلية': 11
        },
        'شارع أم القرى': {
            'حي الصفا - جدة': 5,
            'حي النزهة': 5,
            'جامعة جدة - فرع الفيصلية': 10
        },
        'حي السلامة': {
            'حي المروة - جدة': 7,
            'حي الصفا - جدة': 6,
            'جامعة جدة - فرع الفيصلية': 9
        },
        'حي النزهة': {
            'حي المروة - جدة': 8,
            'حي الصفا - جدة': 7,
            'تقاطع الأمير ماجد': 6,
            'شارع أم القرى': 5,
            'جامعة جدة - فرع الفيصلية': 7
        },
        'جامعة جدة - فرع الفيصلية': {}
    };

    // Fallback fleet entries used only if external buses-data.js is not loaded
    // Default fallback fleet configuration used if external buses-data.js fails to load.
    const FALLBACK_FLEET_POOL = [
        {
            busNumber: 'BUS-201',
            operator: 'شركة مسارات الخير للنقل',
            district: 'حي الصفا - جدة',
            departureTime: '07:00 ص',
            windowMinutes: [410, 455],
            capacity: 30,
            baseBooked: 15,
            coords: [21.5645, 39.1895],
            driverDefault: 'كابتن ماجد الحربي'
        },
        {
            busNumber: 'BUS-202',
            operator: 'شركة مسارات الخير للنقل',
            district: 'حي المروة - جدة',
            departureTime: '07:15 ص',
            windowMinutes: [420, 465],
            capacity: 30,
            baseBooked: 15,
            coords: [21.5810, 39.1880],
            driverDefault: 'كابتن خالد العمري'
        }
    ];

    // Load external bus fleet dataset (UJRIDE_BUSES_DATASET from js/buses-data.js) with safe normalization
    /**
     * Builds and normalizes the active bus fleet array from UJRIDE_BUSES_DATASET (or fallback data),
     * ensuring valid coordinates, seat capacity, and booking counts.
     */
    function buildFleetPool() {
        if (typeof UJRIDE_BUSES_DATASET !== 'undefined' && Array.isArray(UJRIDE_BUSES_DATASET) && UJRIDE_BUSES_DATASET.length > 0) {
            return UJRIDE_BUSES_DATASET.map((bus, index) => {
                const rawDistrict = bus.district || bus.districtShort || (index % 2 === 0 ? 'حي الصفا - جدة' : 'حي المروة - جدة');
                const normalizedDistrict = normalizeDistrict(rawDistrict);
                const defaultCoords = DISTRICT_COORDS[normalizedDistrict] || [21.5735, 39.1985];
                const coords = Array.isArray(bus.coords) && bus.coords.length === 2
                    ? [Number(bus.coords[0]), Number(bus.coords[1])]
                    : defaultCoords;
                const capacity = Number(bus.capacity) || 30;
                const baseBooked = Number.isFinite(Number(bus.baseBooked))
                    ? Number(bus.baseBooked)
                    : Math.floor(capacity * 0.5);

                return {
                    ...bus,
                    busNumber: String(bus.busNumber || bus.bus_id || `BUS-${index + 1}`).trim(),
                    operator: bus.operator || 'شركة مسارات الخير للنقل',
                    district: normalizedDistrict,
                    departureTime: bus.departureTime || '07:00 ص',
                    windowMinutes: Array.isArray(bus.windowMinutes) && bus.windowMinutes.length === 2
                        ? bus.windowMinutes
                        : [410, 570],
                    capacity,
                    baseBooked,
                    coords,
                    driverDefault: bus.driverDefault || 'كابتن الرحلة'
                };
            });
        }
        return FALLBACK_FLEET_POOL;
    }

    // Load external OSMnx street network dataset (UJRIDE_STREETS_NETWORK from js/streets-data.js)
    /**
     * Safely retrieves the loaded Jeddah streets dataset array (UJRIDE_STREETS_NETWORK).
     */
    function getStreetsNetwork() {
        if (typeof UJRIDE_STREETS_NETWORK !== 'undefined' && Array.isArray(UJRIDE_STREETS_NETWORK)) {
            return UJRIDE_STREETS_NETWORK;
        }
        return [];
    }

    const FLEET_POOL = buildFleetPool();
    const STREETS_NETWORK = getStreetsNetwork();

    // Standardizes district names to either Al-Safa or Al-Marwah in Jeddah
    /**
     * Standardizes district name variants (e.g., 'المروة' vs 'حي المروة - جدة') into canonical keys.
     */
    function normalizeDistrict(district) {
        if (!district) return 'حي الصفا - جدة';
        if (String(district).includes('المروة')) return 'حي المروة - جدة';
        return 'حي الصفا - جدة';
    }

    // Normalizes student profile fields, coordinates, and schedule attachment metadata
    /**
     * Sanitizes and normalizes a student profile object, resolving aliases for ID, coordinates,
     * residential address, and attached class schedule metadata.
     */
    function normalizeStudent(raw) {
        if (!raw) return null;
        const id = String(raw.id ?? raw.studentId ?? '').trim();
        if (!id) return null;

        const district = normalizeDistrict(raw.district);
        const defaultCoords = DISTRICT_COORDS[district] || [21.5735, 39.1985];
        const lat = Number(raw.lat ?? raw.homeLat ?? raw.coordinates?.lat ?? (Array.isArray(raw.coords) ? raw.coords[0] : defaultCoords[0]));
        const lng = Number(raw.lng ?? raw.homeLng ?? raw.coordinates?.lng ?? (Array.isArray(raw.coords) ? raw.coords[1] : defaultCoords[1]));
        const homeAddress = raw.homeAddress || raw.address || raw.addressLabel || raw.locationName || district;

        let scheduleFile = null;
        if (raw.scheduleFile) {
            if (typeof raw.scheduleFile === 'string') {
                scheduleFile = { name: raw.scheduleFile, size: 0, type: 'file', dataUrl: null };
            } else if (typeof raw.scheduleFile === 'object' && raw.scheduleFile.name) {
                scheduleFile = { ...raw.scheduleFile };
            }
        }

        return {
            ...raw,
            id,
            name: String(raw.name ?? raw.fullName ?? '').trim(),
            district,
            homeAddress,
            address: homeAddress,
            addressLabel: homeAddress,
            lat: Number.isFinite(lat) ? Number(lat.toFixed(6)) : defaultCoords[0],
            lng: Number.isFinite(lng) ? Number(lng.toFixed(6)) : defaultCoords[1],
            coordinates: {
                lat: Number.isFinite(lat) ? Number(lat.toFixed(6)) : defaultCoords[0],
                lng: Number.isFinite(lng) ? Number(lng.toFixed(6)) : defaultCoords[1]
            },
            scheduleFile
        };
    }

    // Removes duplicate student entries by university ID while merging existing profile data
    /**
     * Deduplicates student records by student ID while preserving the most complete profile
     * and merging any previously uploaded schedule file metadata.
     */
    function deduplicateStudentsList(rawList) {
        if (!Array.isArray(rawList)) return [];
        const uniqueMap = new Map();

        for (const item of rawList) {
            const norm = normalizeStudent(item);
            if (!norm) continue;
            const prev = uniqueMap.get(norm.id);
            if (!prev) {
                uniqueMap.set(norm.id, norm);
            } else {
                const mergedSchedule = norm.scheduleFile && norm.scheduleFile.name
                    ? { ...(prev.scheduleFile || {}), ...norm.scheduleFile }
                    : (prev.scheduleFile || null);
                uniqueMap.set(norm.id, normalizeStudent({
                    ...prev,
                    ...norm,
                    name: norm.name || prev.name,
                    password: norm.password || prev.password,
                    phone: norm.phone || prev.phone,
                    branch: norm.branch || prev.branch,
                    scheduleFile: mergedSchedule,
                    createdAt: prev.createdAt || norm.createdAt || new Date().toISOString()
                }));
            }
        }
        return Array.from(uniqueMap.values());
    }

    // Retrieves and deduplicates all registered student records from localStorage
    /**
     * Fetches all registered students from localStorage, cleans duplicates, and persists the sanitized list.
     */
    function getAllStudents() {
        const raw = JSON.parse(localStorage.getItem(KEYS.STUDENTS) || '[]');
        const cleaned = deduplicateStudentsList(raw);
        if (Array.isArray(raw) && raw.length !== cleaned.length) {
            localStorage.setItem(KEYS.STUDENTS, JSON.stringify(cleaned));
        }
        return cleaned;
    }

    // Inserts or updates a student record in localStorage and syncs the active session if applicable
    /**
     * Creates or updates a student record in localStorage and synchronizes active session storage
     * if the modified record belongs to the currently logged-in student.
     */
    function saveStudentRecord(studentInput) {
        const normalized = normalizeStudent(studentInput);
        if (!normalized || !normalized.id) return null;

        const students = getAllStudents();
        const idx = students.findIndex((s) => s.id === normalized.id);
        if (idx >= 0) {
            students[idx] = normalizeStudent({
                ...students[idx],
                ...normalized,
                name: normalized.name || students[idx].name,
                password: normalized.password || students[idx].password,
                scheduleFile: normalized.scheduleFile !== undefined ? normalized.scheduleFile : students[idx].scheduleFile,
                updatedAt: new Date().toISOString()
            });
        } else {
            students.push({
                ...normalized,
                createdAt: normalized.createdAt || new Date().toISOString()
            });
        }

        const deduped = deduplicateStudentsList(students);
        localStorage.setItem(KEYS.STUDENTS, JSON.stringify(deduped));

        const activeSessionStudent = getCurrentStudent();
        const savedRecord = deduped.find((s) => s.id === normalized.id) || normalized;
        if (activeSessionStudent && activeSessionStudent.id === savedRecord.id) {
            sessionStorage.setItem(KEYS.CURRENT_STUDENT, JSON.stringify(savedRecord));
            sessionStorage.setItem(KEYS.CURRENT_USER, JSON.stringify({
                id: savedRecord.id,
                name: savedRecord.name,
                role: 'student'
            }));
        }
        return savedRecord;
    }

    // Fetches the currently logged-in student's full profile from session and storage
    /**
     * Resolves the currently authenticated student from active session keys, falling back to the master student list.
     */
    function getCurrentStudent() {
        const curStudent = JSON.parse(sessionStorage.getItem(KEYS.CURRENT_STUDENT) || 'null');
        const curUser = JSON.parse(sessionStorage.getItem(KEYS.CURRENT_USER) || 'null');
        const all = getAllStudents();

        if (curStudent && (curStudent.id || curStudent.studentId)) {
            const targetId = String(curStudent.id ?? curStudent.studentId).trim();
            const matched = all.find((s) => s.id === targetId);
            return normalizeStudent({ ...(matched || {}), ...curStudent, id: targetId });
        }
        if (curUser && curUser.role === 'student' && curUser.id) {
            const targetId = String(curUser.id).trim();
            const matched = all.find((s) => s.id === targetId);
            return normalizeStudent(matched || { ...curUser, id: targetId });
        }
        return null;
    }

    // Stores the logged-in student's data in localStorage to maintain session state across pages
    /**
     * Initializes the browser session keys (currentStudent and currentUser) upon student login or registration.
     */
    function setCurrentStudentSession(studentObj) {
        const normalized = normalizeStudent(studentObj);
        if (!normalized) return;
        sessionStorage.setItem(KEYS.CURRENT_STUDENT, JSON.stringify(normalized));
        sessionStorage.setItem(KEYS.CURRENT_USER, JSON.stringify({
            id: normalized.id,
            name: normalized.name,
            role: 'student'
        }));
    }

    // Clears all active user, student, driver, and supervisor session keys upon logout
    /**
     * Clears all active role session keys (Student, Driver, Supervisor) upon user logout.
     */
    function clearSession() {
        sessionStorage.removeItem(KEYS.CURRENT_STUDENT);
        sessionStorage.removeItem(KEYS.CURRENT_USER);
        sessionStorage.removeItem(KEYS.CURRENT_DRIVER);
        sessionStorage.removeItem(KEYS.CURRENT_SUPERVISOR);
    }

    // 1. Dijkstra Shortest Path Algorithm
    // Runs Dijkstra's algorithm on the Jeddah road graph to find the shortest path and travel time to campus
    /**
     * Executes Dijkstra's Shortest Path Algorithm over ROAD_GRAPH to find the minimum-distance route
     * from a student's district to the university campus, returning ordered nodes, GPS polyline, distance (km), and ETA.
     */
    function computeShortestPath(startNode, targetNode = UNIVERSITY_NODE.name) {
        const origin = ROAD_GRAPH[startNode] ? startNode : normalizeDistrict(startNode);
        const distances = {};
        const previous = {};
        const unvisited = new Set(Object.keys(ROAD_GRAPH));

        Object.keys(ROAD_GRAPH).forEach((node) => {
            distances[node] = Infinity;
            previous[node] = null;
        });
        distances[origin] = 0;

        while (unvisited.size > 0) {
            let current = null;
            let smallest = Infinity;
            unvisited.forEach((node) => {
                if (distances[node] < smallest) {
                    smallest = distances[node];
                    current = node;
                }
            });

            if (!current || distances[current] === Infinity) break;
            if (current === targetNode) break;
            unvisited.delete(current);

            const neighbors = ROAD_GRAPH[current] || {};
            Object.entries(neighbors).forEach(([neighbor, weight]) => {
                if (!unvisited.has(neighbor)) return;
                const alt = distances[current] + weight;
                if (alt < distances[neighbor]) {
                    distances[neighbor] = alt;
                    previous[neighbor] = current;
                }
            });
        }

        const path = [];
        let curr = targetNode;
        while (curr) {
            path.unshift(curr);
            if (curr === origin) break;
            curr = previous[curr];
        }

        if (path[0] !== origin) {
            return {
                path: [origin, 'حي النزهة', targetNode],
                coordsPath: [NODE_COORDS[origin], NODE_COORDS['حي النزهة'], NODE_COORDS[targetNode]],
                estimatedMinutes: 15
            };
        }

        return {
            path,
            coordsPath: path.map((n) => NODE_COORDS[n] || UNIVERSITY_NODE.coords),
            estimatedMinutes: Number.isFinite(distances[targetNode]) ? distances[targetNode] : 15
        };
    }

    // 2. Spatial-Temporal Clustering (District + Time Window)
    // Groups students by district and departure time window and computes each cluster's geographic centroid
    /**
     * Groups students into spatial-temporal demand clusters keyed by 'District | Departure Time Slot',
     * computing cluster centroids (mean lat/lng) and optimal shortest paths for fleet planning.
     */
    function clusterStudentsSpatialTemporal(studentsList = getAllStudents(), bookingsList = getAllBookings()) {
        const clusters = {};

        studentsList.forEach((st) => {
            const district = normalizeDistrict(st.district);
            const stBooking = bookingsList.find((b) => String(b.studentId) === st.id && b.status !== 'ملغاة' && b.status !== 'cancelled');
            const timeSlot = (stBooking && stBooking.time) || (district === 'حي المروة - جدة' ? '07:15 ص' : '07:00 ص');
            const clusterKey = `${district} | ${timeSlot}`;

            if (!clusters[clusterKey]) {
                const shortest = computeShortestPath(district);
                clusters[clusterKey] = {
                    clusterId: clusterKey,
                    district,
                    timeSlot,
                    students: [],
                    centroid: { lat: st.lat, lng: st.lng },
                    shortestPath: shortest.path,
                    estimatedMinutes: shortest.estimatedMinutes
                };
            }

            clusters[clusterKey].students.push(st);
            const count = clusters[clusterKey].students.length;
            const sumLat = clusters[clusterKey].students.reduce((acc, s) => acc + Number(s.lat || 0), 0);
            const sumLng = clusters[clusterKey].students.reduce((acc, s) => acc + Number(s.lng || 0), 0);
            clusters[clusterKey].centroid = {
                lat: Number((sumLat / count).toFixed(5)),
                lng: Number((sumLng / count).toFixed(5))
            };
        });

        return Object.values(clusters);
    }

    // Converts formatted Arabic/English time strings (e.g., 07:15 ص) into minutes from midnight
    /**
     * Converts Arabic/English 12-hour or 24-hour time strings (e.g., '07:15 ص') into minutes from midnight.
     */
    function parseTimeToMinutes(timeStr) {
        if (!timeStr) return 435;
        const clean = String(timeStr).trim();
        const match = clean.match(/(\d{1,2}):(\d{2})\s*(ص|م|AM|PM)?/i);
        if (!match) return 435;
        let hours = parseInt(match[1], 10);
        const mins = parseInt(match[2], 10);
        const period = (match[3] || '').toUpperCase();

        if ((period === 'م' || period === 'PM') && hours < 12) hours += 12;
        if ((period === 'ص' || period === 'AM') && hours === 12) hours = 0;
        return hours * 60 + mins;
    }

    // Aggregates all trip bookings across primary and legacy localStorage keys without duplicates
    /**
     * Aggregates and deduplicates all trip bookings across primary, legacy, and active booking storage keys.
     */
    function getAllBookings() {
        const listA = JSON.parse(localStorage.getItem(KEYS.BOOKINGS) || '[]');
        const listB = JSON.parse(localStorage.getItem(KEYS.LEGACY_BOOKINGS) || '[]');
        const single = JSON.parse(localStorage.getItem(KEYS.ACTIVE_BOOKING) || 'null');
        const combined = [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])];

        if (single && single.id && !combined.some((b) => String(b.id) === String(single.id))) {
            combined.unshift(single);
        }
        return combined;
    }

    // 3. CVRPTW: Capacitated Vehicle Routing with Time Windows
    // Solves the Capacitated Vehicle Routing Problem with Time Windows (CVRPTW) to assign the best bus and seat
    /**
     * Solves the Capacitated Vehicle Routing Problem with Time Windows (CVRPTW) using a multi-factor scoring heuristic:
     * evaluates seat capacity, time-window feasibility, and schedule proximity to assign the best bus, seat, and route.
     */
    function assignBusAndRouteCVRPTW({ district, timeStr, tripType = 'ذهاب إلى الجامعة' }) {
        const normDistrict = normalizeDistrict(district);
        const reqMinutes = parseTimeToMinutes(timeStr);
        const allBookings = getAllBookings().filter((b) => b.status !== 'ملغاة' && b.status !== 'cancelled');

        const districtBuses = FLEET_POOL.filter((b) => b.district === normDistrict);
        const candidates = districtBuses.length ? districtBuses : FLEET_POOL;

        const scored = candidates.map((bus) => {
            const realCount = allBookings.filter((b) => (b.busNumber || b.bus) === bus.busNumber).length;
            const currentLoad = bus.baseBooked + realCount;
            const remainingSeats = Math.max(0, bus.capacity - currentLoad);
            const [winStart, winEnd] = bus.windowMinutes;
            const timeDiff = Math.abs(reqMinutes - parseTimeToMinutes(bus.departureTime));
            const withinWindow = reqMinutes >= winStart && reqMinutes <= winEnd;

            let score = timeDiff + (currentLoad / bus.capacity) * 25;
            if (!withinWindow) score += 60;
            if (remainingSeats <= 0) score += 500;

            return {
                ...bus,
                currentLoad,
                remainingSeats,
                withinWindow,
                score
            };
        }).sort((a, b) => a.score - b.score);

        const chosen = scored[0];
        const routeCalc = computeShortestPath(normDistrict, UNIVERSITY_NODE.name);
        const orderedPath = tripType === 'عودة إلى الحي' ? [...routeCalc.path].reverse() : routeCalc.path;
        const seatNumber = `B-${String((chosen.currentLoad % 28) + 1).padStart(2, '0')}`;

        return {
            busNumber: chosen.busNumber,
            operator: chosen.operator,
            capacity: chosen.capacity,
            departureTime: timeStr || chosen.departureTime,
            seat: seatNumber,
            remainingSeats: chosen.remainingSeats,
            occupancyPercent: Math.min(100, Math.round(((chosen.currentLoad + 1) / chosen.capacity) * 100)),
            shortestPath: orderedPath,
            estimatedMinutes: routeCalc.estimatedMinutes
        };
    }

    // 4. Haversine Distance & Dynamic ETA
    // Calculates the great-circle distance in kilometers between two [lat, lng] coordinates
    /**
     * Computes great-circle distance in kilometers between two [lat, lng] coordinates using the Haversine formula.
     */
    function haversineKm(coord1, coord2) {
        const toRad = (deg) => (deg * Math.PI) / 180;
        const [lat1, lon1] = coord1;
        const [lat2, lon2] = coord2;
        const R = 6371;
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    // Estimates remaining travel time in minutes based on distance and average bus speed
    /**
     * Estimates remaining travel time in minutes based on Haversine distance and average urban bus speed (default 35 km/h).
     */
    function calculateEtaMinutes(currentCoords, targetCoords, speedKmh = 35) {
        const distKm = haversineKm(currentCoords, targetCoords);
        return Math.max(1, Math.round((distKm / speedKmh) * 60));
    }

    return {
        KEYS,
        UNIVERSITY_NODE,
        DISTRICT_COORDS,
        NODE_COORDS,
        FLEET_POOL,
        STREETS_NETWORK,
        normalizeDistrict,
        normalizeStudent,
        deduplicateStudentsList,
        getAllStudents,
        saveStudentRecord,
        getCurrentStudent,
        setCurrentStudentSession,
        clearSession,
        computeShortestPath,
        clusterStudentsSpatialTemporal,
        assignBusAndRouteCVRPTW,
        getAllBookings,
        haversineKm,
        calculateEtaMinutes
    };
})();
