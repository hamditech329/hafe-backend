import { v4 as uuid } from "uuid";

export async function seedDefaultMenu(conn, restaurantId) {
  const categories = [
    { name: "Burgers", items: [
      { name: "Classic Beef Burger", price: 180, description: "Beef patty, cheese, lettuce, tomato" },
      { name: "Chicken Burger", price: 160, description: "Grilled chicken, mayo, pickles" },
    ]},
    { name: "Pizza", items: [
      { name: "Margherita Pizza", price: 250, description: "Tomato, mozzarella, basil" },
      { name: "Pepperoni Pizza", price: 290, description: "Tomato, mozzarella, pepperoni" },
    ]},
    { name: "Drinks", items: [
      { name: "Soft Drink", price: 40, description: "Coke, Fanta, or Sprite" },
      { name: "Fresh Juice", price: 70, description: "Seasonal fruit juice" },
    ]},
  ];

  for (let i = 0; i < categories.length; i++) {
    const category = categories[i];
    const categoryId = uuid();

    await conn.execute(
      `INSERT INTO categories (id, restaurant_id, name, sort_order) VALUES (?, ?, ?, ?)`,
      [categoryId, restaurantId, category.name, i]
    );

    for (const item of category.items) {
      await conn.execute(
        `INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price, available)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [uuid(), restaurantId, categoryId, item.name, item.description, item.price]
      );
    }
  }
}
