const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initial seed data for rooms and sample bookings
const initialData = {
  rooms: [
    {
      id: 'superior-ac',
      name: 'Superior AC Room',
      category: 'Deluxe',
      pricePerNight: 3200,
      maxGuests: 2,
      size: '280 sq.ft',
      bedType: 'King Bed',
      totalInventory: 4,
      description: 'Air-conditioned sanctuary featuring warm wooden interiors, plush bedding, high-speed Wi-Fi, and panoramic garden views.',
      amenities: ['Air Conditioning', 'Free Wi-Fi', 'Smart TV', 'En-suite Rain Shower', 'Tea/Coffee Maker', 'Complimentary Breakfast'],
      image: 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=900&q=80'
    },
    {
      id: 'superior-patio',
      name: 'Superior Patio Room',
      category: 'Premium',
      pricePerNight: 4100,
      maxGuests: 3,
      size: '340 sq.ft',
      bedType: 'King Bed + Daybed',
      totalInventory: 3,
      description: 'Ground-floor luxury suite with a private sit-out patio overlooking lush greenery and serene paddy landscapes.',
      amenities: ['Private Patio', 'Air Conditioning', 'Free Wi-Fi', 'Mini Fridge', 'Work Desk', 'Complimentary Breakfast'],
      image: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=900&q=80'
    },
    {
      id: 'executive-villa',
      name: 'Heritage Family Villa',
      category: 'Suite',
      pricePerNight: 6500,
      maxGuests: 4,
      size: '560 sq.ft',
      bedType: '2 Queen Beds',
      totalInventory: 2,
      description: 'Expansive standalone villa crafted for families and extended stays, complete with a living lounge and private deck.',
      amenities: ['Private Deck', 'Living Lounge', '2 Bathrooms', 'Air Conditioning', 'Room Service', 'Complimentary E-Bike Tour'],
      image: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=900&q=80'
    }
  ],
  bookings: []
};

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_FILE)) {
    fs.writeFileSync(STORE_FILE, JSON.stringify(initialData, null, 2));
  }
}

function readStore() {
  ensureStore();
  return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
}

function writeStore(data) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2));
}

// Helper: check date overlap [startA, endA) vs [startB, endB)
function datesOverlap(checkInA, checkOutA, checkInB, checkOutB) {
  return new Date(checkInA) < new Date(checkOutB) && new Date(checkOutA) > new Date(checkInB);
}

// GET /api/rooms - List all room categories
app.get('/api/rooms', (req, res) => {
  const store = readStore();
  res.json(store.rooms);
});

// GET /api/availability?roomId=...&year=...&month=...
// Returns daily available room counts for a given month (1-12)
app.get('/api/availability', (req, res) => {
  const { roomId, year, month } = req.query;
  const store = readStore();
  const room = store.rooms.find(r => r.id === roomId);

  if (!room) {
    return res.status(404).json({ error: 'Room category not found' });
  }

  const y = parseInt(year, 10) || new Date().getFullYear();
  const m = parseInt(month, 10) || new Date().getMonth() + 1;
  const daysInMonth = new Date(y, m, 0).getDate();
  const calendar = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const nextDayDate = new Date(y, m - 1, day + 1);
    const nextDayStr = `${nextDayDate.getFullYear()}-${String(nextDayDate.getMonth() + 1).padStart(2, '0')}-${String(nextDayDate.getDate()).padStart(2, '0')}`;

    const bookedCount = store.bookings.filter(
      b => b.roomId === roomId && b.status !== 'CANCELLED' && datesOverlap(dateStr, nextDayStr, b.checkIn, b.checkOut)
    ).reduce((sum, b) => sum + (b.roomsCount || 1), 0);

    const available = Math.max(0, room.totalInventory - bookedCount);
    calendar.push({
      date: dateStr,
      day,
      available,
      status: available === 0 ? 'sold_out' : available <= 1 ? 'limited' : 'available'
    });
  }

  res.json({ roomId, year: y, month: m, totalInventory: room.totalInventory, calendar });
});

// POST /api/bookings - Create reservation & process payment simulation
app.post('/api/bookings', (req, res) => {
  const {
    roomId,
    checkIn,
    checkOut,
    guests,
    roomsCount = 1,
    guestName,
    guestEmail,
    guestPhone,
    bookingChannel = 'Direct Website',
    paymentMode,
    paymentDetails
  } = req.body;

  if (!roomId || !checkIn || !checkOut || !guestName || !guestEmail || !paymentMode) {
    return res.status(400).json({ error: 'Missing required booking or payment fields.' });
  }

  const start = new Date(checkIn);
  const end = new Date(checkOut);
  const nights = Math.round((end - start) / (1000 * 60 * 60 * 24));

  if (nights <= 0) {
    return res.status(400).json({ error: 'Check-out date must be after check-in date.' });
  }

  const store = readStore();
  const room = store.rooms.find(r => r.id === roomId);
  if (!room) {
    return res.status(404).json({ error: 'Selected room category does not exist.' });
  }

  // Verify availability across every night in range
  for (let i = 0; i < nights; i++) {
    const d1 = new Date(start);
    d1.setDate(start.getDate() + i);
    const d2 = new Date(d1);
    d2.setDate(d1.getDate() + 1);

    const bookedOnNight = store.bookings.filter(
      b => b.roomId === roomId && b.status !== 'CANCELLED' && datesOverlap(d1.toISOString().slice(0, 10), d2.toISOString().slice(0, 10), b.checkIn, b.checkOut)
    ).reduce((sum, b) => sum + (b.roomsCount || 1), 0);

    if (bookedOnNight + Number(roomsCount) > room.totalInventory) {
      return res.status(409).json({
        error: `Insufficient inventory on ${d1.toISOString().slice(0, 10)}. Only ${Math.max(0, room.totalInventory - bookedOnNight)} room(s) left.`
      });
    }
  }

  const subtotal = room.pricePerNight * nights * Number(roomsCount);
  const gst = Math.round(subtotal * 0.12); // 12% Hospitality GST
  const totalAmount = subtotal + gst;

  const paymentStatus = paymentMode === 'Pay at Hotel' ? 'PENDING_AT_DESK' : 'PAID';
  const transactionId = paymentMode === 'Pay at Hotel'
    ? 'DESK-' + Date.now().toString().slice(-6)
    : 'TXN-' + Math.random().toString(36).substring(2, 10).toUpperCase();

  const newBooking = {
    bookingId: 'BK-' + Date.now().toString().slice(-6),
    roomId,
    roomName: room.name,
    checkIn,
    checkOut,
    nights,
    guests: Number(guests) || 2,
    roomsCount: Number(roomsCount),
    guestName,
    guestEmail,
    guestPhone: guestPhone || '',
    bookingChannel,
    paymentMode,
    paymentReference: paymentDetails || '',
    paymentStatus,
    transactionId,
    subtotal,
    gst,
    totalAmount,
    status: 'CONFIRMED',
    createdAt: new Date().toISOString()
  };

  store.bookings.push(newBooking);
  writeStore(store);

  res.status(201).json({
    message: 'Reservation confirmed successfully!',
    booking: newBooking
  });
});

// GET /api/bookings - View all bookings (Front-desk / Guest lookup)
app.get('/api/bookings', (req, res) => {
  const store = readStore();
  res.json(store.bookings.slice().reverse());
});

app.listen(PORT, () => {
  ensureStore();
  console.log(`Hotel Booking Server running at http://localhost:${PORT}`);
});