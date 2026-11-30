-- Run as database owner after 010. Every fixture and publication rolls back.
-- No account email is sent and no physical file is uploaded.
begin;
set local request.jwt.claim.sub='';
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('a1000000-0000-4000-8000-000000000001','discovery-high@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE A High"}'),
('a1000000-0000-4000-8000-000000000002','discovery-nine@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE B Nine"}'),
('a1000000-0000-4000-8000-000000000003','discovery-unknown@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE C Unknown"}'),
('a1000000-0000-4000-8000-000000000004','discovery-private@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE D Private"}'),
('a1000000-0000-4000-8000-000000000005','discovery-unconfirmed@example.invalid',null,'{"full_name":"DISCOVERY_FIXTURE E Unconfirmed"}'),
('a1000000-0000-4000-8000-000000000006','discovery-viewer@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE F Viewer","account_type":"VIEWER"}'),
('a1000000-0000-4000-8000-000000000007','discovery-teacher@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE G Teacher"}'),
('a1000000-0000-4000-8000-000000000008','discovery-admin@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE H Admin"}'),
('a1000000-0000-4000-8000-000000000009','discovery-reader@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE I Reader"}'),
('a1000000-0000-4000-8000-000000000010','discovery-unverified-reader@example.invalid',null,'{"full_name":"DISCOVERY_FIXTURE J Reader","account_type":"VIEWER"}'),
('a1000000-0000-4000-8000-000000000011','discovery-literal@example.invalid',now(),'{"full_name":"DISCOVERY_FIXTURE% Literal"}');
update public.profiles set role='TEACHER' where id='a1000000-0000-4000-8000-000000000007';
update public.profiles set role='ADMIN' where id='a1000000-0000-4000-8000-000000000008';

do $$ begin
    if exists(select 1 from public.profiles where id::text like 'a1000000-%' and discovery_enabled) then
        raise exception 'New students were opted in without choosing discovery';
    end if;
    if not has_column_privilege('authenticated','public.profiles','cgpa','UPDATE')
        or not has_column_privilege('authenticated','public.profiles','graduation_year','UPDATE')
        or not has_column_privilege('authenticated','public.profiles','discovery_enabled','UPDATE')
        or has_column_privilege('authenticated','public.profiles','role','UPDATE')
        or has_column_privilege('authenticated','public.profiles','identity_verified','UPDATE')
        or has_column_privilege('authenticated','public.profiles','email','UPDATE') then
        raise exception 'Discovery profile privileges are incorrect';
    end if;
    if has_function_privilege('anon','public.search_students(text,numeric,numeric,text,text,text,integer,boolean,boolean,text,integer,integer)','EXECUTE')
        or has_function_privilege('anon','public.student_shared_work(uuid,integer,integer)','EXECUTE') then
        raise exception 'Anonymous users can enumerate discovery profiles';
    end if;
end $$;

update public.profiles set department='Computer Science',programme='BTech',skills='Java, SQL, research',
    bio='Interested in accessible software',website='https://example.invalid/work',student_number='DISCOVERY_DO_NOT_EXPOSE_ID',
    cgpa=9.40,graduation_year=2027,discovery_enabled=true
where id='a1000000-0000-4000-8000-000000000001';
update public.profiles set identity_verified=true,verified_by='a1000000-0000-4000-8000-000000000008',verified_at=now()
where id='a1000000-0000-4000-8000-000000000001';
update public.profiles set department='Computer Science',programme='BTech',skills='Python',cgpa=9.00,graduation_year=2028,discovery_enabled=true
where id='a1000000-0000-4000-8000-000000000002';
update public.profiles set department='Physics',programme='BSc',skills='Research',graduation_year=2027,discovery_enabled=true
where id='a1000000-0000-4000-8000-000000000003';
update public.profiles set department='Mathematics',programme='BSc',skills='SQL_100%',cgpa=2.00,graduation_year=2026,discovery_enabled=true
where id='a1000000-0000-4000-8000-000000000011';
update public.profiles set cgpa=9.80 where id='a1000000-0000-4000-8000-000000000004';
update public.profiles set cgpa=10,discovery_enabled=true where id in
('a1000000-0000-4000-8000-000000000005','a1000000-0000-4000-8000-000000000006','a1000000-0000-4000-8000-000000000007','a1000000-0000-4000-8000-000000000008');

insert into public.portfolio_projects(id,student_id,title,description) values
('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Community fixture','DISCOVERY_DO_NOT_EXPOSE_PROJECT_DESCRIPTION'),
('a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000001','Link-only fixture','Private description'),
('a2000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000001','Unpublished fixture','Private description'),
('a2000000-0000-4000-8000-000000000004','a1000000-0000-4000-8000-000000000004','Private owner publication','Private description');
insert into public.requests(id,student_id,type,reason) values
('a3000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Internship','DISCOVERY_DO_NOT_EXPOSE_REASON');

set local role authenticated;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000001';
select public.publish_share('PROJECT','a2000000-0000-4000-8000-000000000001','Public project preview','Curated project summary','Student','','COMMUNITY','{}');
select public.publish_share('PROJECT','a2000000-0000-4000-8000-000000000002','Link-only preview','Curated link summary','Student','','LINK','{}');
select public.publish_share('NOC','a3000000-0000-4000-8000-000000000001','Public NOC preview','Curated NOC summary','Student','','BOTH','{}');
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000004';
select public.publish_share('PROJECT','a2000000-0000-4000-8000-000000000004','Private owner shared preview','','Student','','COMMUNITY','{}');

set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000006';
do $$ declare result jsonb; student jsonb; work jsonb; key_name text;begin
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE');
    if result->>'total'<>'4' or jsonb_array_length(result->'students')<>4 then raise exception 'Directory leaked private/unverified/nonstudent profiles or omitted eligible students';end if;
    foreach key_name in array array['email','student_number','role','verified_by','verified_at','discovery_enabled','created_at'] loop
        if exists(select 1 from jsonb_array_elements(result->'students') as item(value) where item.value ? key_name) then
            raise exception 'Directory exposed protected field %',key_name;
        end if;
    end loop;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',minimum_cgpa=>9);
    if result->>'total'<>'1' or result->'students'->0->>'id'<>'a1000000-0000-4000-8000-000000000001' then raise exception 'Above 9 CGPA must exclude 9.00, missing grades, and private accounts';end if;
    student:=result->'students'->0;
    if (student->>'shared_count')::integer<>2 or (student->>'cgpa')::numeric<>9.40 then raise exception 'Shared count included a link-only/private entry or CGPA changed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',maximum_cgpa=>9);
    if result->>'total'<>'2' then raise exception 'Maximum CGPA must include 9.00 but exclude unknown grades';end if;
    result:=public.search_students(search_text=>'discovery_fixture',department_filter=>' COMPUTER ',programme_filter=>'tech',skill_filter=>'JAVA',graduation_year_filter=>2027,verified_only=>true,has_shared_work=>true);
    if result->>'total'<>'1' then raise exception 'Combined normalized filters failed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',verified_only=>true);
    if result->>'total'<>'1' then raise exception 'Verified identity filter failed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',has_shared_work=>true);
    if result->>'total'<>'1' then raise exception 'Shared work filter failed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',skill_filter=>'SQL_100%');
    if result->>'total'<>'1' or result->'students'->0->>'id'<>'a1000000-0000-4000-8000-000000000011' then raise exception 'Skill wildcard characters were not treated literally';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE%');
    if result->>'total'<>'1' then raise exception 'Free-search percent matched arbitrary text';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',sort_by=>'cgpa_desc',page_size=>1,page_offset=>0);
    if result->>'total'<>'4' or result->'students'->0->>'id'<>'a1000000-0000-4000-8000-000000000001' then raise exception 'Descending score sort or count failed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',sort_by=>'cgpa_asc',page_size=>1,page_offset=>0);
    if result->'students'->0->>'id'<>'a1000000-0000-4000-8000-000000000011' then raise exception 'Ascending score sort failed';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',sort_by=>'cgpa_desc',page_size=>1,page_offset=>3);
    if result->'students'->0->>'id'<>'a1000000-0000-4000-8000-000000000003' then raise exception 'Unknown CGPA must sort last';end if;
    result:=public.search_students(search_text=>'DISCOVERY_FIXTURE',page_offset=>30);
    if result->>'total'<>'4' or jsonb_array_length(result->'students')<>0 then raise exception 'Empty page lost total count';end if;
    work:=public.student_shared_work('a1000000-0000-4000-8000-000000000001');
    if work->>'total'<>'2' or jsonb_array_length(work->'shares')<>2
        or work::text like '%DISCOVERY_DO_NOT_EXPOSE%' or work::text like '%Link-only%' or work::text like '%Unpublished%' then
        raise exception 'Student work leaked private fields or noncommunity publications';
    end if;
    if public.student_shared_work('a1000000-0000-4000-8000-000000000004')->>'total'<>'0'
        or public.student_shared_work('a1000000-0000-4000-8000-000000000099')->>'total'<>'0' then raise exception 'Private or missing student could be enumerated by work endpoint';end if;
    if public.student_shared_work('a1000000-0000-4000-8000-000000000001',1,1)->>'total'<>'2'
        or jsonb_array_length(public.student_shared_work('a1000000-0000-4000-8000-000000000001',1,1)->'shares')<>1 then raise exception 'Shared work pagination failed';end if;
    if exists(select 1 from public.profiles where id='a1000000-0000-4000-8000-000000000001') then raise exception 'Discovery weakened raw profile RLS';end if;
    update public.profiles set cgpa=10,discovery_enabled=false where id='a1000000-0000-4000-8000-000000000001';
    if found then raise exception 'Viewer edited another student through profile update';end if;
    begin perform public.search_students(minimum_cgpa=>11);raise exception 'Invalid CGPA accepted';exception when invalid_parameter_value then null;end;
    begin perform public.search_students(minimum_cgpa=>9,maximum_cgpa=>8);raise exception 'Inverted CGPA range accepted';exception when invalid_parameter_value then null;end;
    begin perform public.search_students(page_size=>51);raise exception 'Oversized page accepted';exception when invalid_parameter_value then null;end;
    begin perform public.search_students(page_offset=>-1);raise exception 'Negative offset accepted';exception when invalid_parameter_value then null;end;
    begin perform public.search_students(sort_by=>'role');raise exception 'Invalid sort accepted';exception when invalid_parameter_value then null;end;
    begin perform public.search_students(search_text=>repeat('a',201));raise exception 'Unbounded search accepted';exception when invalid_parameter_value then null;end;
    begin perform public.student_shared_work(null);raise exception 'Missing student accepted';exception when invalid_parameter_value then null;end;
end $$;

-- All verified account roles can search the same opted-in projection.
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000009';
do $$ begin if public.search_students(search_text=>'DISCOVERY_FIXTURE')->>'total'<>'4' then raise exception 'Student reader cannot discover';end if;end $$;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000007';
do $$ begin if public.search_students(search_text=>'DISCOVERY_FIXTURE')->>'total'<>'4' then raise exception 'Teacher directory bypassed opt-in';end if;end $$;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000008';
do $$ begin if public.search_students(search_text=>'DISCOVERY_FIXTURE')->>'total'<>'4' then raise exception 'Administrator directory bypassed opt-in';end if;end $$;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000010';
do $$ begin
    begin perform public.search_students();raise exception 'Unverified caller searched';exception when insufficient_privilege then null;end;
    begin perform public.student_shared_work('a1000000-0000-4000-8000-000000000001');raise exception 'Unverified caller read student work';exception when insufficient_privilege then null;end;
end $$;
set local request.jwt.claim.sub='';
do $$ begin begin perform public.search_students();raise exception 'Missing subject searched';exception when insufficient_privilege then null;end;end $$;
reset role;
set local role anon;
do $$ begin
    begin perform public.search_students();raise exception 'Anonymous search allowed';exception when insufficient_privilege then null;end;
    begin perform public.student_shared_work('a1000000-0000-4000-8000-000000000001');raise exception 'Anonymous student work allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;

-- Owner edits, missing-value storage, validation, immediate opt-out and role changes.
set local role authenticated;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000001';
do $$ begin
    update public.profiles set cgpa=9.55,graduation_year=2029,discovery_enabled=false where id=auth.uid();
    if not found then raise exception 'Owner cannot edit discovery fields';end if;
    begin update public.profiles set cgpa=10.01 where id=auth.uid();raise exception 'CGPA above 10 accepted';exception when check_violation then null;end;
    begin update public.profiles set cgpa=-0.01 where id=auth.uid();raise exception 'Negative CGPA accepted';exception when check_violation then null;end;
    begin update public.profiles set graduation_year=1900 where id=auth.uid();raise exception 'Invalid graduation year accepted';exception when check_violation then null;end;
end $$;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000006';
do $$ begin
    if public.search_students(search_text=>'DISCOVERY_FIXTURE',minimum_cgpa=>9)->>'total'<>'0'
        or public.student_shared_work('a1000000-0000-4000-8000-000000000001')->>'total'<>'0' then raise exception 'Profile opt-out did not immediately revoke discovery';end if;
end $$;
reset role;
set local request.jwt.claim.sub='';
update public.profiles set discovery_enabled=true,role='VIEWER' where id='a1000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub='a1000000-0000-4000-8000-000000000006';
do $$ begin
    if public.search_students(search_text=>'DISCOVERY_FIXTURE',minimum_cgpa=>9)->>'total'<>'0'
        or public.student_shared_work('a1000000-0000-4000-8000-000000000001')->>'total'<>'0' then raise exception 'Former student retained directory presence';end if;
end $$;
reset role;
rollback;
select 'Student discovery privacy and filter checks passed; all fixtures rolled back.' as result;
