from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field

from .. import destination_catalog
from ..deps import get_conn, require_admin

router = APIRouter()


class OptionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    division_id: int
    name: str = Field(min_length=1, max_length=200)


class OptionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default=None, min_length=1, max_length=200)
    is_active: bool = None


@router.get("/destination-options/{kind}")
def list_options(kind: Literal["category", "location"], division_id: int, include_inactive: bool = False,
                 conn=Depends(get_conn)):
    return destination_catalog.list_items(conn, kind, division_id, include_inactive)


@router.post("/destination-options/{kind}", status_code=201)
def create_option(kind: Literal["category", "location"], body: OptionIn, response: Response, conn=Depends(get_conn),
                  session=Depends(require_admin)):
    return destination_catalog.create(conn, kind, body.division_id, body.name)


@router.patch("/destination-options/{kind}/{option_id}")
def update_option(kind: Literal["category", "location"], option_id: int, body: OptionPatch,
                  conn=Depends(get_conn), session=Depends(require_admin)):
    return destination_catalog.update(conn, kind, option_id, body.model_dump(exclude_unset=True))


@router.delete("/destination-options/category/{option_id}", status_code=204)
def delete_category(option_id: int, conn=Depends(get_conn), session=Depends(require_admin)):
    destination_catalog.delete_category(conn, option_id)
