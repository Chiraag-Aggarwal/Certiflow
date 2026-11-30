-- Apply once after 009_private_remarks.sql. Existing students are not opted in.
-- Discovery is a separate, curated profile projection; private profile RLS stays unchanged.
begin;

alter table public.profiles
    add column cgpa numeric(4,2) check (cgpa between 0 and 10),
    add column graduation_year integer check (graduation_year between 2000 and 2100),
    add column discovery_enabled boolean not null default false;

grant update(cgpa, graduation_year, discovery_enabled) on public.profiles to authenticated;

create index profiles_discovery_name on public.profiles(lower(full_name), id)
    where discovery_enabled and role = 'STUDENT';
create index profiles_discovery_cgpa on public.profiles(cgpa desc, id)
    where discovery_enabled and role = 'STUDENT';
create index share_publications_discovery_owner on public.share_publications(owner_id, published_at desc, id)
    where audience in ('COMMUNITY','BOTH');

create function public.search_students(
    search_text text default '',
    minimum_cgpa numeric default null,
    maximum_cgpa numeric default null,
    department_filter text default '',
    programme_filter text default '',
    skill_filter text default '',
    graduation_year_filter integer default null,
    verified_only boolean default false,
    has_shared_work boolean default false,
    sort_by text default 'name',
    page_size integer default 30,
    page_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    query_text text := lower(btrim(coalesce(search_text,'')));
    query_department text := lower(btrim(coalesce(department_filter,'')));
    query_programme text := lower(btrim(coalesce(programme_filter,'')));
    query_skill text := lower(btrim(coalesce(skill_filter,'')));
    chosen_sort text := lower(btrim(coalesce(sort_by,'name')));
    take_rows integer := coalesce(page_size,30);
    skip_rows integer := coalesce(page_offset,0);
    result jsonb;
begin
    if not exists(select 1 from public.profiles caller join auth.users u on u.id=caller.id
        where caller.id=auth.uid() and u.email_confirmed_at is not null
            and caller.role in ('STUDENT','VIEWER','TEACHER','ADMIN')) then
        raise exception 'Sign in with a verified account to discover students.' using errcode='42501';
    end if;
    if char_length(query_text)>200 or char_length(query_department)>120
        or char_length(query_programme)>120 or char_length(query_skill)>300
        or (minimum_cgpa is not null and minimum_cgpa not between 0 and 10)
        or (maximum_cgpa is not null and maximum_cgpa not between 0 and 10)
        or (minimum_cgpa is not null and maximum_cgpa is not null and minimum_cgpa>maximum_cgpa)
        or (graduation_year_filter is not null and graduation_year_filter not between 2000 and 2100)
        or chosen_sort not in ('name','cgpa_desc','cgpa_asc','recent')
        or take_rows not between 1 and 50 or skip_rows not between 0 and 100000 then
        raise exception 'Choose valid search filters and a page of 1 to 50 students.' using errcode='22023';
    end if;

    -- strpos treats %, _ and backslashes as literal search text, not SQL wildcards.
    -- A minimum means strictly ABOVE, so above 9 excludes exactly 9.00 and unknown CGPA.
    with candidates as materialized (
        select p.id, p.full_name, p.department, p.programme, p.skills, p.bio, p.website,
            p.cgpa, p.graduation_year, p.identity_verified, p.created_at,
            (select count(*) from public.share_publications s where s.owner_id=p.id
                and s.audience in ('COMMUNITY','BOTH')) as shared_count
        from public.profiles p join auth.users u on u.id=p.id
        where p.role='STUDENT' and p.discovery_enabled and u.email_confirmed_at is not null
            and (query_text='' or strpos(lower(concat_ws(' ',p.full_name,p.department,p.programme,p.skills,p.bio)),query_text)>0)
            and (minimum_cgpa is null or p.cgpa>minimum_cgpa)
            and (maximum_cgpa is null or p.cgpa<=maximum_cgpa)
            and (query_department='' or strpos(lower(p.department),query_department)>0)
            and (query_programme='' or strpos(lower(p.programme),query_programme)>0)
            and (query_skill='' or strpos(lower(p.skills),query_skill)>0)
            and (graduation_year_filter is null or p.graduation_year=graduation_year_filter)
            and (not coalesce(verified_only,false) or p.identity_verified)
    ), filtered as materialized (
        select * from candidates where not coalesce(has_shared_work,false) or shared_count>0
    ), ranked as (
        select *, row_number() over(order by
            case when chosen_sort='cgpa_desc' then cgpa end desc nulls last,
            case when chosen_sort='cgpa_asc' then cgpa end asc nulls last,
            case when chosen_sort='recent' then created_at end desc,
            lower(full_name), id) as position
        from filtered
    ), page as (
        select * from ranked order by position limit take_rows offset skip_rows
    )
    select jsonb_build_object(
        'students',coalesce((select jsonb_agg(jsonb_build_object(
            'id',id,'full_name',full_name,'department',department,'programme',programme,
            'skills',skills,'bio',bio,'website',website,'cgpa',cgpa,'graduation_year',graduation_year,
            'identity_verified',identity_verified,'shared_count',shared_count) order by position) from page),'[]'::jsonb),
        'total',(select count(*) from filtered)) into result;
    return result;
end;
$$;
revoke all on function public.search_students(text,numeric,numeric,text,text,text,integer,boolean,boolean,text,integer,integer) from public, anon, authenticated;
grant execute on function public.search_students(text,numeric,numeric,text,text,text,integer,boolean,boolean,text,integer,integer) to authenticated;

create function public.student_shared_work(student_id uuid, page_size integer default 20, page_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    target_id uuid := student_id;
    take_rows integer := coalesce(page_size,20);
    skip_rows integer := coalesce(page_offset,0);
    result jsonb;
begin
    if not exists(select 1 from public.profiles caller join auth.users u on u.id=caller.id
        where caller.id=auth.uid() and u.email_confirmed_at is not null
            and caller.role in ('STUDENT','VIEWER','TEACHER','ADMIN')) then
        raise exception 'Sign in with a verified account to view shared work.' using errcode='42501';
    end if;
    if target_id is null or take_rows not between 1 and 50 or skip_rows not between 0 and 100000 then
        raise exception 'Choose a student and a page of 1 to 50 publications.' using errcode='22023';
    end if;

    -- Link-only publications stay link-only. Opt-out and role changes immediately
    -- remove this profile association; they do not unpublish independently shared work.
    with allowed as materialized (
        select s.id,s.published_at from public.share_publications s
        join public.profiles p on p.id=s.owner_id join auth.users u on u.id=p.id
        where p.id=target_id and p.role='STUDENT' and p.discovery_enabled
            and u.email_confirmed_at is not null and s.audience in ('COMMUNITY','BOTH')
    ), page as (
        select * from allowed order by published_at desc,id limit take_rows offset skip_rows
    )
    select jsonb_build_object(
        'shares',coalesce((select jsonb_agg(public.share_payload(id) order by published_at desc,id) from page),'[]'::jsonb),
        'total',(select count(*) from allowed)) into result;
    return result;
end;
$$;
revoke all on function public.student_shared_work(uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.student_shared_work(uuid,integer,integer) to authenticated;

comment on column public.profiles.cgpa is 'Optional self-reported CGPA on a 10-point scale; identity verification does not verify grades.';
comment on column public.profiles.discovery_enabled is 'Opt in to the curated student directory for signed-in verified accounts. Emails and institution IDs are never returned by discovery.';
notify pgrst, 'reload schema';
commit;
