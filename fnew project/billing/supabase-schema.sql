create extension if not exists pgcrypto;

create table if not exists public.products (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(name) between 1 and 140),
    sku text,
    price numeric(12, 2) not null check (price > 0),
    stock integer not null default 0 check (stock >= 0),
    reorder_level integer not null default 5 check (reorder_level >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists products_owner_sku_unique
    on public.products (owner_id, lower(sku))
    where sku is not null and length(trim(sku)) > 0;

create table if not exists public.sales (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    invoice_number text not null,
    customer_name text check (customer_name is null or char_length(customer_name) <= 120),
    currency text not null default 'KES' check (currency = 'KES'),
    tax_rate numeric(5, 2) not null check (tax_rate >= 0 and tax_rate <= 100),
    subtotal numeric(12, 2) not null default 0 check (subtotal >= 0),
    tax_amount numeric(12, 2) not null default 0 check (tax_amount >= 0),
    total numeric(12, 2) not null default 0 check (total >= 0),
    created_at timestamptz not null default now(),
    unique (owner_id, invoice_number)
);

create table if not exists public.sale_items (
    id uuid primary key default gen_random_uuid(),
    sale_id uuid not null references public.sales(id) on delete cascade,
    product_id uuid references public.products(id) on delete set null,
    product_name text not null,
    quantity integer not null check (quantity > 0),
    unit_price numeric(12, 2) not null check (unit_price > 0),
    line_total numeric(12, 2) not null check (line_total > 0)
);

create index if not exists products_owner_name_idx on public.products (owner_id, name);
create index if not exists sales_owner_created_idx on public.sales (owner_id, created_at desc);
create index if not exists sale_items_sale_idx on public.sale_items (sale_id);

alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

drop policy if exists "Owners can read their products" on public.products;
create policy "Owners can read their products"
    on public.products for select to authenticated
    using ((select auth.uid()) = owner_id);

drop policy if exists "Owners can add their products" on public.products;
create policy "Owners can add their products"
    on public.products for insert to authenticated
    with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can update their products" on public.products;
create policy "Owners can update their products"
    on public.products for update to authenticated
    using ((select auth.uid()) = owner_id)
    with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can read their sales" on public.sales;
create policy "Owners can read their sales"
    on public.sales for select to authenticated
    using ((select auth.uid()) = owner_id);

drop policy if exists "Owners can read their sale items" on public.sale_items;
create policy "Owners can read their sale items"
    on public.sale_items for select to authenticated
    using (
        exists (
            select 1
            from public.sales
            where sales.id = sale_items.sale_id
              and sales.owner_id = (select auth.uid())
        )
    );

create or replace function public.create_sale(
    p_customer_name text,
    p_tax_rate numeric,
    p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_owner_id uuid := auth.uid();
    v_sale_id uuid := gen_random_uuid();
    v_invoice_number text;
    v_line record;
    v_product public.products%rowtype;
    v_subtotal numeric(12, 2) := 0;
    v_tax_amount numeric(12, 2) := 0;
begin
    if v_owner_id is null then
        raise exception 'Sign in is required to record a sale.';
    end if;
    if p_tax_rate is null or p_tax_rate < 0 or p_tax_rate > 100 then
        raise exception 'Tax rate must be between 0 and 100 percent.';
    end if;
    if p_customer_name is not null and char_length(p_customer_name) > 120 then
        raise exception 'Customer name is too long.';
    end if;
    if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
        raise exception 'Add at least one product to the sale.';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_items) as item(product_id uuid, quantity integer)
        where item.product_id is null or item.quantity is null or item.quantity <= 0
    ) then
        raise exception 'Sale quantities must be positive whole numbers.';
    end if;

    v_invoice_number := 'ST-' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDD-HH24MISS')
        || '-' || upper(substr(replace(v_sale_id::text, '-', ''), 1, 6));

    insert into public.sales (id, owner_id, invoice_number, customer_name, tax_rate)
    values (v_sale_id, v_owner_id, v_invoice_number, nullif(trim(p_customer_name), ''), p_tax_rate);

    for v_line in
        select item.product_id, sum(item.quantity)::integer as quantity
        from jsonb_to_recordset(p_items) as item(product_id uuid, quantity integer)
        group by item.product_id
        order by item.product_id
    loop
        select *
        into v_product
        from public.products as product
        where product.id = v_line.product_id
          and product.owner_id = v_owner_id
        for update;

        if not found then
            raise exception 'A selected product is not in your inventory.';
        end if;
        if v_product.stock < v_line.quantity then
            raise exception 'Not enough stock for "%". Available: %.', v_product.name, v_product.stock;
        end if;

        insert into public.sale_items (
            sale_id, product_id, product_name, quantity, unit_price, line_total
        ) values (
            v_sale_id,
            v_product.id,
            v_product.name,
            v_line.quantity,
            v_product.price,
            round(v_product.price * v_line.quantity, 2)
        );

        update public.products
        set stock = stock - v_line.quantity,
            updated_at = now()
        where id = v_product.id;

        v_subtotal := v_subtotal + round(v_product.price * v_line.quantity, 2);
    end loop;

    v_tax_amount := round(v_subtotal * p_tax_rate / 100, 2);
    update public.sales
    set subtotal = v_subtotal,
        tax_amount = v_tax_amount,
        total = v_subtotal + v_tax_amount
    where id = v_sale_id;

    return v_sale_id;
end;
$$;

revoke all on function public.create_sale(text, numeric, jsonb) from public;
revoke all on function public.create_sale(text, numeric, jsonb) from anon;
revoke all on function public.create_sale(text, numeric, jsonb) from authenticated;
grant execute on function public.create_sale(text, numeric, jsonb) to authenticated;

grant select, insert, update on public.products to authenticated;
grant select on public.sales to authenticated;
grant select on public.sale_items to authenticated;
