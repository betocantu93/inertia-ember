use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("ideas", |table| {
            table.id();
            table.string("title");
            table.text("body");
            table.string("category").index();
            table.integer("votes").default(0);
            table.timestamps();
        })
        .await
}
