-- CoCart (Instamart Group Delivery System) - Seed Products (24 items across 7 categories)

INSERT INTO public.products (id, name, description, category, price, image_url, unit, available) VALUES
-- 1. Fruits and Vegetables
('11111111-1111-4111-8111-111111110001', 'Fresh Robusta Bananas', 'Naturally ripened sweet yellow bananas, ideal for hostel breakfasts and smoothies.', 'Fruits and Vegetables', 45.00, 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=600&q=80', '6 pcs', TRUE),
('11111111-1111-4111-8111-111111110002', 'Shimla Royal Apples', 'Crisp, juicy red apples sourced directly from mountain orchards.', 'Fruits and Vegetables', 160.00, 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?auto=format&fit=crop&w=600&q=80', '4 pcs (500 g)', TRUE),
('11111111-1111-4111-8111-111111110003', 'Farm Fresh Tomatoes', 'Firm red hybrid tomatoes, perfect for everyday cooking and salads.', 'Fruits and Vegetables', 38.00, 'https://images.unsplash.com/photo-1546470427-e26264be0b0d?auto=format&fit=crop&w=600&q=80', '500 g', TRUE),
('11111111-1111-4111-8111-111111110004', 'Baby Spinach Pack', 'Pre-washed tender green spinach leaves ready for quick stir-fries and bowls.', 'Fruits and Vegetables', 40.00, 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?auto=format&fit=crop&w=600&q=80', '250 g', TRUE),

-- 2. Dairy and Bread
('11111111-1111-4111-8111-111111110005', 'Creamy Toned Milk', 'Pasteurized fresh toned milk pouch for tea, coffee, and cereal.', 'Dairy and Bread', 32.00, 'https://images.unsplash.com/photo-1563636619-e9143da7973b?auto=format&fit=crop&w=600&q=80', '500 ml', TRUE),
('11111111-1111-4111-8111-111111110006', 'Whole Wheat Sandwich Bread', 'Soft 100% whole wheat bread loaf baked fresh every morning.', 'Dairy and Bread', 55.00, 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=600&q=80', '400 g', TRUE),
('11111111-1111-4111-8111-111111110007', 'Farm Fresh Brown Eggs', 'Protein-rich cage-free brown eggs packed safely in a 6-egg tray.', 'Dairy and Bread', 78.00, 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=600&q=80', '6 pcs', TRUE),
('11111111-1111-4111-8111-111111110008', 'Greek Style Plain Curd', 'Thick, creamy probiotic yogurt cup for lunch sides or snacks.', 'Dairy and Bread', 65.00, 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=600&q=80', '400 g', TRUE),

-- 3. Snacks
('11111111-1111-4111-8111-111111110009', 'Kettle Cooked Sea Salt Chips', 'Crunchy thick-cut potato chips lightly seasoned with sea salt.', 'Snacks', 50.00, 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=600&q=80', '110 g', TRUE),
('11111111-1111-4111-8111-111111110010', 'Roasted Peri-Peri Makhana', 'Light, crunchy foxnuts roasted with spicy peri-peri seasoning.', 'Snacks', 95.00, 'https://images.unsplash.com/photo-1599490659213-e2b9527bd087?auto=format&fit=crop&w=600&q=80', '70 g', TRUE),
('11111111-1111-4111-8111-111111110011', 'Dark Chocolate Almond Cookies', 'Rich cocoa cookies studded with toasted California almonds.', 'Snacks', 110.00, 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?auto=format&fit=crop&w=600&q=80', '150 g', TRUE),
('11111111-1111-4111-8111-111111110012', 'Salted Trail Mix Pouch', 'Energy-packed mix of roasted peanuts, cashews, raisins, and seeds.', 'Snacks', 135.00, 'https://images.unsplash.com/photo-1536591375667-f4c1f406a30b?auto=format&fit=crop&w=600&q=80', '180 g', TRUE),

-- 4. Beverages
('11111111-1111-4111-8111-111111110013', 'Cold Brew Hazelnut Coffee', 'Smooth chilled Arabica cold brew blended with roasted hazelnut notes.', 'Beverages', 85.00, 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=600&q=80', '250 ml', TRUE),
('11111111-1111-4111-8111-111111110014', 'Cold-Pressed Valencia Orange Juice', '100% pure orange juice with zero added sugar or preservatives.', 'Beverages', 120.00, 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=600&q=80', '300 ml', TRUE),
('11111111-1111-4111-8111-111111110015', 'Classic Masala Chai Premix', 'Instant aromatic cardamom and ginger tea sachets for late-night study.', 'Beverages', 145.00, 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=600&q=80', '10 sachets', TRUE),

-- 5. Instant Food
('11111111-1111-4111-8111-111111110016', 'Spicy Korean Ramen Bowl', 'Quick 4-minute hot noodle bowl with rich chili-garlic broth.', 'Instant Food', 99.00, 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=600&q=80', '115 g', TRUE),
('11111111-1111-4111-8111-111111110017', 'Classic Masala Instant Noodles (4-Pack)', 'Student favourite 2-minute masala noodles family pack.', 'Instant Food', 60.00, 'https://images.unsplash.com/photo-1612929633738-8fe44f7ec841?auto=format&fit=crop&w=600&q=80', '280 g', TRUE),
('11111111-1111-4111-8111-111111110018', 'Ready-to-Eat Dal Makhani', 'Heat-and-eat slow-simmered black lentils in buttery tomato gravy.', 'Instant Food', 125.00, 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=600&q=80', '300 g', TRUE),
('11111111-1111-4111-8111-111111110019', 'Crunchy Peanut Butter Jar', 'High-protein roasted peanut spread for quick toast and shakes.', 'Instant Food', 180.00, 'https://images.unsplash.com/photo-1590080875515-8a3a8dc5735e?auto=format&fit=crop&w=600&q=80', '340 g', TRUE),

-- 6. Personal Care
('11111111-1111-4111-8111-111111110020', 'Aloe & Tea Tree Face Wash', 'Gentle daily foaming cleanser for fresh, oil-free skin.', 'Personal Care', 175.00, 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80', '100 ml', TRUE),
('11111111-1111-4111-8111-111111110021', 'Herbal Mint Toothpaste', 'Fresh mint cavity-protection gel toothpaste.', 'Personal Care', 88.00, 'https://images.unsplash.com/photo-1559599101-f09722fb4948?auto=format&fit=crop&w=600&q=80', '150 g', TRUE),
('11111111-1111-4111-8111-111111110022', 'Moisturizing Hand Sanitizer Gel', '70% alcohol pocket sanitizer with soothing chamomile extract.', 'Personal Care', 65.00, 'https://images.unsplash.com/photo-1584483766114-2cea6facdf57?auto=format&fit=crop&w=600&q=80', '100 ml', TRUE),

-- 7. Household Essentials
('11111111-1111-4111-8111-111111110023', 'Liquid Laundry Detergent', 'Concentrated front/top-load detergent pod-free liquid bottle.', 'Household Essentials', 220.00, 'https://images.unsplash.com/photo-1610557892470-55d9e80c0bce?auto=format&fit=crop&w=600&q=80', '500 ml', TRUE),
('11111111-1111-4111-8111-111111110024', '2-Ply Soft Facial Tissues Box', 'Ultra-soft absorbent tissues for desk, dorm, and travel.', 'Household Essentials', 90.00, 'https://images.unsplash.com/photo-1583947215259-38e31be8751f?auto=format&fit=crop&w=600&q=80', '100 pulls', TRUE)
ON CONFLICT (id) DO NOTHING;
